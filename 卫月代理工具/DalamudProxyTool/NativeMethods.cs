using System.Runtime.InteropServices;

namespace DalamudProxyTool;

internal static class NativeMethods
{
    public const int HWND_BROADCAST = 0xFFFF;

    public static readonly int WmShowMainWindow =
        RegisterWindowMessage("DalamudProxyTool.ShowMainWindow");

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int RegisterWindowMessage(string message);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindow(string? className, string windowName);

    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
}
