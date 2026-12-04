// 7zctx.cpp — 资源管理器新版右键菜单扩展（MSIX 包化 COM 服务）
// 作用：在「应用扩展」菜单里提供「强制压缩（占用文件）」，调用同目录下的 7z-open.ps1
// 编译：cl /O2 /MT /DUNICODE /D_UNICODE /LD 7zctx.cpp /link /DEF:7zctx.def
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <shlwapi.h>
#include <cstdarg>
#include <cstdio>
#include <cwchar>
#include <new>
#include <string>
#include <vector>

#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "shlwapi.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "uuid.lib")
#pragma comment(lib, "advapi32.lib")

// {A7B3C2D1-5E4F-4A9B-8C7D-6E5F4A3B2C1D}
static const CLSID CLSID_ForceZip =
{ 0xA7B3C2D1, 0x5E4F, 0x4A9B, { 0x8C, 0x7D, 0x6E, 0x5F, 0x4A, 0x3B, 0x2C, 0x1D } };

static HMODULE g_hModule = nullptr;
static LONG    g_cRefDll  = 0;

// ---------- 小工具 ----------

static void Log(const wchar_t* fmt, ...)
{
    wchar_t path[MAX_PATH];
    if (!GetTempPathW(MAX_PATH, path)) return;
    wcscat_s(path, L"forcezip.log");

    wchar_t buf[1024];
    va_list ap;
    va_start(ap, fmt);
    _vsnwprintf_s(buf, _TRUNCATE, fmt, ap);
    va_end(ap);

    HANDLE h = CreateFileW(path, FILE_APPEND_DATA, FILE_SHARE_READ, nullptr,
                           OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return;

    SYSTEMTIME st; GetLocalTime(&st);
    wchar_t line[1200];
    int n = _snwprintf_s(line, _TRUNCATE, L"[%02d:%02d:%02d] %s\r\n",
                         st.wHour, st.wMinute, st.wSecond, buf);
    DWORD written = 0;
    WriteFile(h, line, (DWORD)(n * sizeof(wchar_t)), &written, nullptr);
    CloseHandle(h);
}

// 本 DLL 所在目录（扩展根目录，7z-open.ps1 与图标都在这里）
static std::wstring ModuleDir()
{
    wchar_t path[MAX_PATH];
    DWORD n = GetModuleFileNameW(g_hModule, path, MAX_PATH);
    if (n == 0) return std::wstring();
    std::wstring s(path, n);
    size_t p = s.find_last_of(L"\\/");
    if (p == std::wstring::npos) return std::wstring();
    return s.substr(0, p);
}

static std::wstring ScriptPath()
{
    // 1) 与 DLL 同目录（分发用）
    std::wstring dir = ModuleDir();
    if (!dir.empty()) {
        std::wstring p = dir + L"\\7z-open.ps1";
        if (PathFileExistsW(p.c_str())) return p;
    }
    // 2) 注册表覆盖
    wchar_t buf[MAX_PATH] = { 0 };
    DWORD cb = sizeof(buf) - sizeof(wchar_t);
    if (RegGetValueW(HKEY_CURRENT_USER, L"Software\\ForceZip", L"Script",
                     RRF_RT_REG_SZ, nullptr, buf, &cb) == ERROR_SUCCESS) {
        if (wcslen(buf) > 0 && PathFileExistsW(buf)) return std::wstring(buf);
    }
    return std::wstring();
}

static std::wstring IconPath()
{
    std::wstring dir = ModuleDir();
    if (dir.empty()) return std::wstring();
    std::wstring p = dir + L"\\nanazip.ico";
    if (PathFileExistsW(p.c_str())) return p;
    return std::wstring();
}

static std::wstring Quote(const std::wstring& s)
{
    std::wstring out = L"\"";
    for (wchar_t c : s) {
        if (c == L'"') out += L"\\\"";
        else out += c;
    }
    out += L"\"";
    return out;
}

// 取选中项的文件系统路径
static void CollectPaths(IShellItemArray* psia, std::vector<std::wstring>& out)
{
    out.clear();
    if (!psia) { Log(L"CollectPaths: psia=null"); return; }

    DWORD count = 0;
    HRESULT hr = psia->GetCount(&count);
    if (FAILED(hr)) { Log(L"CollectPaths: GetCount hr=0x%08X", (unsigned)hr); return; }

    for (DWORD i = 0; i < count; ++i) {
        IShellItem* psi = nullptr;
        hr = psia->GetItemAt(i, &psi);
        if (FAILED(hr) || !psi) { Log(L"CollectPaths: GetItemAt(%u) hr=0x%08X", i, (unsigned)hr); continue; }

        PWSTR psz = nullptr;
        hr = psi->GetDisplayName(SIGDN_FILESYSPATH, &psz);
        if (SUCCEEDED(hr) && psz) {
            out.push_back(psz);
            CoTaskMemFree(psz);
        } else {
            Log(L"CollectPaths: GetDisplayName(%u) hr=0x%08X", i, (unsigned)hr);
        }
        psi->Release();
    }
    if (out.empty()) Log(L"CollectPaths: count=%u 取得=0", count);
}

// 启动 powershell 跑脚本（新控制台，能看到 7z 进度）
static bool Launch(const std::vector<std::wstring>& paths)
{
    std::wstring script = ScriptPath();
    if (script.empty() || paths.empty()) {
        Log(L"Launch: script or paths empty (script=%s, n=%u)", script.c_str(), (unsigned)paths.size());
        return false;
    }

    wchar_t sys[MAX_PATH];
    if (!GetSystemDirectoryW(sys, MAX_PATH)) return false;
    std::wstring ps = std::wstring(sys) + L"\\WindowsPowerShell\\v1.0\\powershell.exe";

    std::wstring args = L"-NoProfile -ExecutionPolicy Bypass -File " + Quote(script);
    for (const auto& p : paths) {
        args += L" ";
        args += Quote(p);
    }

    std::wstring cmdline = Quote(ps) + L" " + args;
    std::vector<wchar_t> mutableCmd(cmdline.begin(), cmdline.end());
    mutableCmd.push_back(L'\0');

    STARTUPINFOW si = { sizeof(si) };
    PROCESS_INFORMATION pi = { 0 };

    BOOL ok = CreateProcessW(ps.c_str(), mutableCmd.data(), nullptr, nullptr, FALSE,
                             CREATE_NEW_CONSOLE, nullptr, nullptr, &si, &pi);
    if (ok) {
        Log(L"启动成功 pid=%u, 脚本=%s", pi.dwProcessId, script.c_str());
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
    } else {
        Log(L"CreateProcess 失败 err=%u", GetLastError());
    }
    return ok != FALSE;
}

// ---------- IExplorerCommand ----------

class Cmd : public IExplorerCommand
{
public:
    Cmd() { InterlockedIncrement(&g_cRefDll); }
    virtual ~Cmd() { InterlockedDecrement(&g_cRefDll); }

    // IUnknown
    IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override
    {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (riid == IID_IUnknown || riid == IID_IExplorerCommand)
            *ppv = static_cast<IExplorerCommand*>(this);
        if (!*ppv) return E_NOINTERFACE;
        AddRef();
        return S_OK;
    }
    IFACEMETHODIMP_(ULONG) AddRef() override { return InterlockedIncrement(&m_ref); }
    IFACEMETHODIMP_(ULONG) Release() override
    {
        ULONG r = InterlockedDecrement(&m_ref);
        if (r == 0) delete this;
        return r;
    }

    // IExplorerCommand
    IFACEMETHODIMP GetTitle(IShellItemArray* psia, LPWSTR* ppszName) override
    {
        if (!ppszName) return E_POINTER;
        std::vector<std::wstring> paths;
        CollectPaths(psia, paths);

        std::wstring title;
        if (paths.size() <= 1) {
            title = L"强制压缩（占用文件）";
        } else {
            title = L"强制压缩 " + std::to_wstring(paths.size()) + L" 项（占用文件）";
        }
        return SHStrDupW(title.c_str(), ppszName);
    }

    IFACEMETHODIMP GetIcon(IShellItemArray*, LPWSTR* ppszIcon) override
    {
        if (!ppszIcon) return E_POINTER;
        *ppszIcon = nullptr;
        std::wstring ico = IconPath();
        if (ico.empty()) return S_FALSE;
        return SHStrDupW(ico.c_str(), ppszIcon);
    }

    IFACEMETHODIMP GetToolTip(IShellItemArray*, LPWSTR* ppszInfotip) override
    {
        if (ppszInfotip) *ppszInfotip = nullptr;
        return S_FALSE;
    }

    IFACEMETHODIMP GetCanonicalName(GUID* pguid) override
    {
        if (!pguid) return E_POINTER;
        *pguid = CLSID_ForceZip;
        return S_OK;
    }

    IFACEMETHODIMP GetState(IShellItemArray* psia, BOOL, EXPCMDSTATE* pState) override
    {
        if (!pState) return E_POINTER;
        std::vector<std::wstring> paths;
        CollectPaths(psia, paths);
        *pState = paths.empty() ? ECS_HIDDEN : ECS_ENABLED;
        return S_OK;
    }

    IFACEMETHODIMP Invoke(IShellItemArray* psia, IBindCtx*) override
    {
        std::vector<std::wstring> paths;
        CollectPaths(psia, paths);
        if (paths.empty()) return E_FAIL;
        return Launch(paths) ? S_OK : E_FAIL;
    }

    IFACEMETHODIMP GetFlags(EXPCMDFLAGS* pFlags) override
    {
        if (!pFlags) return E_POINTER;
        *pFlags = ECF_DEFAULT;
        return S_OK;
    }

    IFACEMETHODIMP EnumSubCommands(IEnumExplorerCommand** ppEnum) override
    {
        if (ppEnum) *ppEnum = nullptr;
        return E_NOTIMPL;
    }

private:
    LONG m_ref = 1;
};

// ---------- 导出 ----------

STDAPI DllGetClassObject(REFCLSID rclsid, REFIID riid, void** ppv)
{
    if (!ppv) return E_POINTER;
    *ppv = nullptr;
    if (!IsEqualCLSID(rclsid, CLSID_ForceZip)) return CLASS_E_CLASSNOTAVAILABLE;

    struct Factory : public IClassFactory
    {
        LONG ref = 1;
        IFACEMETHODIMP QueryInterface(REFIID i, void** p) override
        {
            if (!p) return E_POINTER;
            *p = nullptr;
            if (i == IID_IUnknown || i == IID_IClassFactory) *p = static_cast<IClassFactory*>(this);
            if (!*p) return E_NOINTERFACE;
            AddRef();
            return S_OK;
        }
        IFACEMETHODIMP_(ULONG) AddRef() override { return InterlockedIncrement(&ref); }
        IFACEMETHODIMP_(ULONG) Release() override
        {
            ULONG r = InterlockedDecrement(&ref);
            if (r == 0) delete this;
            return r;
        }
        IFACEMETHODIMP CreateInstance(IUnknown* outer, REFIID i, void** p) override
        {
            if (outer) return CLASS_E_NOAGGREGATION;
            Cmd* c = new (std::nothrow) Cmd();
            if (!c) return E_OUTOFMEMORY;
            HRESULT hr = c->QueryInterface(i, p);
            c->Release();
            return hr;
        }
        IFACEMETHODIMP LockServer(BOOL) override { return S_OK; }
    };

    Factory* f = new (std::nothrow) Factory();
    if (!f) return E_OUTOFMEMORY;
    HRESULT hr = f->QueryInterface(riid, ppv);
    f->Release();
    return hr;
}

STDAPI DllCanUnloadNow()
{
    return (g_cRefDll == 0) ? S_OK : S_FALSE;
}

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID)
{
    if (reason == DLL_PROCESS_ATTACH) {
        g_hModule = hModule;
        DisableThreadLibraryCalls(hModule);
        wchar_t img[MAX_PATH] = { 0 };
        DWORD pid = GetCurrentProcessId();
        HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
        DWORD cb = MAX_PATH;
        if (h) { QueryFullProcessImageNameW(h, 0, img, &cb); CloseHandle(h); }
        Log(L"DLL 加载 pid=%u 宿主=%s 目录=%s", (unsigned)pid, img, ModuleDir().c_str());
    }
    return TRUE;
}
