// installer.cpp — 单文件安装器：释放内嵌载荷并安装「强制压缩」右键扩展
// 清单里声明 requireAdministrator，双击即提权；安装逻辑复用 setup.ps1
#include <windows.h>
#include <shlwapi.h>
#include <string>
#include <vector>

#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "shlwapi.lib")
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "advapi32.lib")

#define IDR_MSIX 101
#define IDR_CER  102
#define IDR_PS1  103

static bool ExtractRes(int id, const std::wstring& dst)
{
    HRSRC hr = FindResourceW(nullptr, MAKEINTRESOURCEW(id), MAKEINTRESOURCEW(10));
    if (!hr) return false;
    DWORD size = SizeofResource(nullptr, hr);
    HGLOBAL hg = LoadResource(nullptr, hr);
    if (!hg) return false;
    void* src = LockResource(hg);
    if (!src) return false;

    HANDLE h = CreateFileW(dst.c_str(), GENERIC_WRITE, 0, nullptr,
                           CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    DWORD written = 0;
    BOOL ok = WriteFile(h, src, size, &written, nullptr);
    CloseHandle(h);
    return ok && written == size;
}

static std::wstring ReadFileUtf8(const std::wstring& path)
{
    HANDLE h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
                           OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return L"(无法读取安装日志)";
    DWORD size = GetFileSize(h, nullptr);
    std::string bytes(size, '\0');
    DWORD got = 0;
    ReadFile(h, &bytes[0], size, &got, nullptr);
    CloseHandle(h);
    bytes.resize(got);

    int n = MultiByteToWideChar(CP_UTF8, 0, bytes.c_str(), (int)bytes.size(), nullptr, 0);
    std::wstring out(n, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, bytes.c_str(), (int)bytes.size(), &out[0], n);
    return out;
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, LPWSTR, int)
{
    wchar_t tmp[MAX_PATH] = { 0 };
    GetTempPathW(MAX_PATH, tmp);

    wchar_t dir[MAX_PATH];
    swprintf_s(dir, L"%sForceZipSetup_%u", tmp, GetTickCount());
    if (!CreateDirectoryW(dir, nullptr)) {
        MessageBoxW(nullptr, L"无法创建临时目录。", L"ForceZip 强制压缩", MB_ICONERROR);
        return 1;
    }

    std::wstring d(dir);
    std::wstring pMsix = d + L"\\ForceZip.msix";
    std::wstring pCer  = d + L"\\forcezip.cer";
    std::wstring pPs1  = d + L"\\setup.ps1";

    if (!ExtractRes(IDR_MSIX, pMsix) || !ExtractRes(IDR_CER, pCer) || !ExtractRes(IDR_PS1, pPs1)) {
        MessageBoxW(nullptr, L"释放安装文件失败（资源损坏）。", L"ForceZip 强制压缩", MB_ICONERROR);
        return 2;
    }

    wchar_t sys[MAX_PATH] = { 0 };
    GetSystemDirectoryW(sys, MAX_PATH);
    std::wstring ps = std::wstring(sys) + L"\\WindowsPowerShell\\v1.0\\powershell.exe";

    std::wstring cmd = L"\"" + ps + L"\" -NoProfile -ExecutionPolicy Bypass -File \"" + pPs1 + L"\"";
    std::vector<wchar_t> buf(cmd.begin(), cmd.end());
    buf.push_back(L'\0');

    STARTUPINFOW si = { sizeof(si) };
    PROCESS_INFORMATION pi = { 0 };
    BOOL started = CreateProcessW(nullptr, buf.data(), nullptr, nullptr, FALSE,
                                  CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
    if (!started) {
        MessageBoxW(nullptr, L"无法启动安装脚本。", L"ForceZip 强制压缩", MB_ICONERROR);
        return 3;
    }
    WaitForSingleObject(pi.hProcess, INFINITE);
    DWORD code = 0;
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);

    std::wstring log = ReadFileUtf8(std::wstring(tmp) + L"forcezip_setup.log");
    bool quiet = (wcsstr(GetCommandLineW(), L"/quiet") != nullptr) ||
                 (wcsstr(GetCommandLineW(), L"/s") != nullptr);
    if (!quiet) {
        if (code == 0) {
            MessageBoxW(nullptr, log.c_str(), L"安装完成", MB_ICONINFORMATION);
        } else {
            MessageBoxW(nullptr, log.c_str(), L"安装失败", MB_ICONERROR);
        }
    }

    // 清理临时文件
    DeleteFileW(pMsix.c_str());
    DeleteFileW(pCer.c_str());
    DeleteFileW(pPs1.c_str());
    RemoveDirectoryW(dir);
    return (int)code;
}
