// 7zpack.cpp — 包清单要求的宿主程序（Application Executable），兼作拖放目标
// 把文件/文件夹拖到它上面，等同于「强制压缩（占用文件）」
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shlwapi.h>
#include <string>
#include <vector>

#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "shlwapi.lib")
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "ole32.lib")

static std::wstring ExeDir()
{
    wchar_t path[MAX_PATH];
    DWORD n = GetModuleFileNameW(nullptr, path, MAX_PATH);
    std::wstring s(path, n);
    size_t p = s.find_last_of(L"\\/");
    return (p == std::wstring::npos) ? std::wstring() : s.substr(0, p);
}

static std::wstring Quote(const std::wstring& s)
{
    std::wstring out = L"\"";
    for (wchar_t c : s) { if (c == L'"') out += L"\\\""; else out += c; }
    out += L"\"";
    return out;
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, LPWSTR lpCmdLine, int)
{
    int argc = 0;
    LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    if (!argv || argc < 2) {
        MessageBoxW(nullptr,
                    L"把要打包的文件或文件夹拖到本程序上即可。\n\n"
                    L"等价于资源管理器右键里的「强制压缩（占用文件）」。",
                    L"强制压缩", MB_ICONINFORMATION);
        if (argv) LocalFree(argv);
        return 0;
    }

    std::wstring script = ExeDir() + L"\\7z-open.ps1";
    if (!PathFileExistsW(script.c_str())) {
        MessageBoxW(nullptr, L"找不到同目录下的 7z-open.ps1。", L"强制压缩", MB_ICONERROR);
        LocalFree(argv);
        return 1;
    }

    wchar_t sys[MAX_PATH];
    GetSystemDirectoryW(sys, MAX_PATH);
    std::wstring ps = std::wstring(sys) + L"\\WindowsPowerShell\\v1.0\\powershell.exe";

    std::wstring args = L"-NoProfile -ExecutionPolicy Bypass -File " + Quote(script);
    for (int i = 1; i < argc; ++i) { args += L" "; args += Quote(argv[i]); }

    std::wstring cmdline = Quote(ps) + L" " + args;
    std::vector<wchar_t> buf(cmdline.begin(), cmdline.end());
    buf.push_back(L'\0');

    STARTUPINFOW si = { sizeof(si) };
    PROCESS_INFORMATION pi = { 0 };
    BOOL ok = CreateProcessW(ps.c_str(), buf.data(), nullptr, nullptr, FALSE,
                             CREATE_NEW_CONSOLE, nullptr, nullptr, &si, &pi);
    if (ok) { CloseHandle(pi.hThread); CloseHandle(pi.hProcess); }

    LocalFree(argv);
    return ok ? 0 : 1;
}
