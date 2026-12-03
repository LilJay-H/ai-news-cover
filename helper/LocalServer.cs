// 本机服务：只监听 127.0.0.1:47821，提供 /ping、/theme（长轮询系统深浅色）、/open（白名单外链拉到前台）。
// 只放行 https://aihot.news/ 下的网址，跨域只回应壁纸自己的来源。
// 注意：系统自带的 csc 只支持 C# 5。
using System;
using System.Diagnostics;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;

static class LocalServer
{
    public const int Port = 47821;

    [DllImport("user32.dll")]
    static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")]
    static extern bool AllowSetForegroundWindow(int pid);

    // 壁纸页面的 Origin：Lively 本地页发出 "null" 或 file://，WebView2 映射页发出 https://*.localhost。
    // 直接请求（无 Origin 头，如 /ping 探测）放行；其余外部 https 站点一律拒绝。
    static bool OriginAllowed(string origin)
    {
        if (string.IsNullOrEmpty(origin)) return true;
        if (origin == "null" || origin.StartsWith("file://", StringComparison.OrdinalIgnoreCase)) return true;
        Uri u;
        if (!Uri.TryCreate(origin, UriKind.Absolute, out u)) return false;
        if (u.Scheme != "https" && u.Scheme != "http") return false;
        string h = u.Host.ToLowerInvariant();
        return h == "localhost" || h.EndsWith(".localhost", StringComparison.Ordinal);
    }

    public static bool Allowed(string url)
    {
        if (string.IsNullOrEmpty(url) || url.Length > 2000) return false;
        foreach (char c in url)
            if (c <= ' ' || c == '"' || c == '<' || c == '>' || c == '^' || c == '|') return false;
        Uri u;
        if (!Uri.TryCreate(url, UriKind.Absolute, out u)) return false;
        return u.Scheme == "https" && u.Host == "aihot.news" && u.Port == 443 && string.IsNullOrEmpty(u.UserInfo);
    }

    static readonly object openLock = new object();
    static string lastOpenUrl;
    static int lastOpenTick;

    /// <summary>同一网址 2 秒内只打开一次（防双开）；真正打开时记一行日志。</summary>
    public static void OpenInBrowser(string url)
    {
        lock (openLock)
        {
            int now = Environment.TickCount;
            if (url == lastOpenUrl && unchecked(now - lastOpenTick) < 2000)
            {
                Log.Write("外链：2 秒内重复，忽略 " + url);
                return;
            }
            lastOpenUrl = url;
            lastOpenTick = now;
        }
        Log.Write("外链：打开 " + url);
        // 让系统允许“被我们唤起的浏览器”到前台：先发一次按键，再放开前台限制。
        keybd_event(0x12, 0, 0, UIntPtr.Zero);
        keybd_event(0x12, 0, 2, UIntPtr.Zero);
        AllowSetForegroundWindow(-1);
        ProcessStartInfo psi = new ProcessStartInfo(url);
        psi.UseShellExecute = true;
        Process.Start(psi);
    }

    public static void Serve()
    {
        // 端口被占（例如旧版本还没完全退出）时每 5 秒重试，不让整个程序退出
        for (;;)
        {
            HttpListener l = new HttpListener();
            try
            {
                l.Prefixes.Add("http://127.0.0.1:" + Port + "/");
                l.Start();
            }
            catch { try { l.Close(); } catch { } Thread.Sleep(5000); continue; }
            while (true)
            {
                HttpListenerContext c;
                try { c = l.GetContext(); }
                catch { break; }
                ThreadPool.QueueUserWorkItem(Handle, c);
            }
            try { l.Close(); } catch { }
            Thread.Sleep(2000);
        }
    }

    static string ReadTheme()
    {
        object v = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1);
        return (v is int && (int)v == 0) ? "dark" : "light";
    }

    static void Handle(object state)
    {
        HttpListenerContext c = (HttpListenerContext)state;
        int status = 404;
        try
        {
            string origin = c.Request.Headers["Origin"];
            bool originOk = OriginAllowed(origin);
            if (originOk && origin != null)
            {
                c.Response.AddHeader("Access-Control-Allow-Origin", origin);
                c.Response.AddHeader("Vary", "Origin");
                c.Response.AddHeader("Access-Control-Allow-Private-Network", "true");
                c.Response.AddHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
                c.Response.AddHeader("Access-Control-Allow-Headers", "*");
                c.Response.AddHeader("Access-Control-Max-Age", "600");
            }
            string path = c.Request.Url.AbsolutePath;
            if (c.Request.HttpMethod == "OPTIONS") status = originOk ? 204 : 403;
            else if (!originOk) status = 403;
            else if (path == "/ping") status = 204;
            else if (path == "/theme")
            {
                string cur = ReadTheme();
                string wait = c.Request.QueryString["wait"];
                if (wait == "dark" || wait == "light")
                {
                    int waited = 0;
                    while (cur == wait && waited < 25000) { Thread.Sleep(250); waited += 250; cur = ReadTheme(); }
                }
                byte[] body = Encoding.ASCII.GetBytes(cur);
                c.Response.ContentType = "text/plain";
                c.Response.ContentLength64 = body.Length;
                c.Response.OutputStream.Write(body, 0, body.Length);
                status = 200;
            }
            else if (path == "/open")
            {
                string url = c.Request.QueryString["url"];
                if (!string.IsNullOrEmpty(origin) && Allowed(url)) { OpenInBrowser(url); status = 204; }
                else status = 403;
            }
        }
        catch { status = 500; }
        try { if (status != 200) c.Response.StatusCode = status; c.Response.Close(); } catch { }
    }
}
