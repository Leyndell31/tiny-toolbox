// testcom.cpp — 端到端验证：实例化包化 COM，调用 IExplorerCommand
#include <windows.h>
#include <shobjidl.h>
#include <shlobj.h>
#include <cstdio>

#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "uuid.lib")

static const CLSID TARGET =
{ 0xA7B3C2D1, 0x5E4F, 0x4A9B, { 0x8C, 0x7D, 0x6E, 0x5F, 0x4A, 0x3B, 0x2C, 0x1D } };

// 用码点打印，避开控制台代码页问题
static void Dump(const wchar_t* tag, const wchar_t* s)
{
    wprintf(L"%s len=%u cp=", tag, s ? (unsigned)wcslen(s) : 0);
    if (s) for (const wchar_t* p = s; *p; ++p) wprintf(L"%04X ", (unsigned)*p);
    wprintf(L"\n");
}

int wmain(int argc, wchar_t** argv)
{
    CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

    IExplorerCommand* cmd = nullptr;
    HRESULT hr = CoCreateInstance(TARGET, nullptr, CLSCTX_ALL, IID_PPV_ARGS(&cmd));
    wprintf(L"[1] CoCreateInstance hr=0x%08X\n", hr);
    if (FAILED(hr) || !cmd) return 1;

    wchar_t* title = nullptr;
    hr = cmd->GetTitle(nullptr, &title);
    wprintf(L"[2] GetTitle(NULL) hr=0x%08X\n", hr);
    Dump(L"    title", title);
    if (title) CoTaskMemFree(title);

    if (argc < 2) { cmd->Release(); CoUninitialize(); return 0; }

    IShellItem* psi = nullptr;
    hr = SHCreateItemFromParsingName(argv[1], nullptr, IID_PPV_ARGS(&psi));
    wprintf(L"[3] SHCreateItemFromParsingName hr=0x%08X\n", hr);
    if (FAILED(hr)) { cmd->Release(); CoUninitialize(); return 2; }

    IShellItemArray* psia = nullptr;
    hr = SHCreateShellItemArrayFromShellItem(psi, IID_PPV_ARGS(&psia));
    wprintf(L"[4] SHCreateShellItemArrayFromShellItem hr=0x%08X\n", hr);

    if (SUCCEEDED(hr) && psia) {
        DWORD cnt = 0;
        HRESULT h2 = psia->GetCount(&cnt);
        wprintf(L"[5] psia->GetCount=%u hr=0x%08X\n", cnt, h2);

        IShellItem* it = nullptr;
        h2 = psia->GetItemAt(0, &it);
        wprintf(L"[6] GetItemAt hr=0x%08X\n", h2);
        if (SUCCEEDED(h2) && it) {
            LPWSTR path = nullptr;
            h2 = it->GetDisplayName(SIGDN_FILESYSPATH, &path);
            wprintf(L"[7] GetDisplayName(FILESYSPATH) hr=0x%08X\n", h2);
            Dump(L"    path", path);
            if (path) CoTaskMemFree(path);
            it->Release();
        }

        EXPCMDSTATE st = ECS_HIDDEN;
        hr = cmd->GetState(psia, FALSE, &st);
        wprintf(L"[8] GetState hr=0x%08X state=%d (0=ENABLED 1=DISABLED 2=HIDDEN)\n", hr, (int)st);

        wchar_t* t2 = nullptr;
        hr = cmd->GetTitle(psia, &t2);
        wprintf(L"[9] GetTitle(array) hr=0x%08X\n", hr);
        Dump(L"    title", t2);
        if (t2) CoTaskMemFree(t2);

        if (argc >= 3 && wcscmp(argv[2], L"invoke") == 0) {
            hr = cmd->Invoke(psia, nullptr);
            wprintf(L"[10] Invoke hr=0x%08X\n", hr);
        }
        psia->Release();
    }

    psi->Release();
    cmd->Release();
    CoUninitialize();
    return 0;
}
