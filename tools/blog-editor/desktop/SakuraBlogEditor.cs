using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Sakura 写作台")]
[assembly: AssemblyProduct("Sakura 写作台")]

internal sealed class WritingDesk : Form
{
    private readonly WebView2 browser = new WebView2 { Dock = DockStyle.Fill };
    private readonly StringBuilder backendErrors = new StringBuilder();
    private readonly Stopwatch startup = Stopwatch.StartNew();
    private static readonly string LogDirectory = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SakuraBlogEditor");

    private void LogStage(string stage)
    {
        try
        {
            Directory.CreateDirectory(LogDirectory);
            File.AppendAllText(Path.Combine(LogDirectory, "startup.log"),
                DateTime.Now.ToString("s") + " +" + startup.ElapsedMilliseconds + "ms " + stage + Environment.NewLine);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
    private Process backend;
    private bool checkingClose;
    private bool allowClose;

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new WritingDesk());
    }

    private WritingDesk()
    {
        Text = "Sakura 写作台";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1240, 790);
        MinimumSize = new Size(540, 500);
        AutoScaleMode = AutoScaleMode.Dpi;
        Controls.Add(browser);
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            LogStage("launch");
            Text = "Sakura 写作台 · 正在启动本地服务";
            Uri origin = await StartBackend();
            if (IsDisposed) return;
            LogStage("backend ready");
            Text = "Sakura 写作台 · 正在加载编辑器";
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "SakuraBlogEditor", "WebView2");
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (IsDisposed) return;
            await browser.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;

            var web = browser.CoreWebView2;
            web.Settings.AreBrowserAcceleratorKeysEnabled = false;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.IsWebMessageEnabled = false;
            web.NavigationStarting += (sender, args) => { args.Cancel = !IsEditorUrl(args.Uri, origin); };
            web.FrameNavigationStarting += (sender, args) =>
            {
                args.Cancel = !args.Uri.StartsWith("about:", StringComparison.Ordinal) && !IsEditorUrl(args.Uri, origin);
            };
            web.NewWindowRequested += (sender, args) => { args.Handled = true; };
            web.DownloadStarting += (sender, args) => { args.Cancel = true; };
            web.NavigationCompleted += (sender, args) =>
            {
                Text = "Sakura 写作台";
                LogStage(args.IsSuccess ? "editor loaded" : "navigation failed: " + args.WebErrorStatus);
            };
            web.Navigate(origin.AbsoluteUri);
        }
        catch (Exception error)
        {
            if (IsDisposed) return;
            LogStage("failed: " + error.GetType().Name);
            MessageBox.Show(this, error.Message, "无法启动 Sakura 写作台", MessageBoxButtons.OK, MessageBoxIcon.Error);
            allowClose = true;
            Close();
        }
    }

    private async Task<Uri> StartBackend()
    {
        string[] config = File.ReadAllLines(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "installation.txt"));
        if (config.Length != 2)
            throw new InvalidOperationException("安装配置无效。请在博客目录重新运行 npm run blog:desktop。");
        string project = config[0];
        string node = config[1];
        string service = Path.Combine(project, "tools", "blog-editor", "server.js");
        if (!File.Exists(service) || !File.Exists(node))
            throw new InvalidOperationException("找不到博客项目或 Node.js。请在博客目录重新运行 npm run blog:desktop。");

        backend = new Process
        {
            StartInfo = new ProcessStartInfo(node, "\"" + service + "\" --desktop")
            {
                WorkingDirectory = project,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
            },
        };
        backend.ErrorDataReceived += (sender, e) =>
        {
            if (e.Data == null) return;
            lock (backendErrors)
            {
                if (backendErrors.Length < 2400) backendErrors.AppendLine(e.Data);
            }
        };
        backend.Start();
        LogStage("node started");
        backend.BeginErrorReadLine();
        var ready = backend.StandardOutput.ReadLineAsync();
        if (await Task.WhenAny(ready, Task.Delay(45000)) != ready)
            throw new TimeoutException("本地写作服务在 45 秒内没有返回地址。启动日志位于 " +
                Path.Combine(LogDirectory, "startup.log"));
        string address = await ready;
        Uri origin;
        if (Uri.TryCreate(address, UriKind.Absolute, out origin) && IsEditorUrl(address, origin)) return origin;
        lock (backendErrors)
        {
            throw new InvalidOperationException("本地写作服务启动失败。请先在博客目录运行 npm ci。\n\n" + backendErrors);
        }
    }

    private static bool IsEditorUrl(string address, Uri origin)
    {
        Uri target;
        return Uri.TryCreate(address, UriKind.Absolute, out target) &&
            target.Scheme == "http" && target.Host == "127.0.0.1" &&
            target.Port == origin.Port && target.AbsolutePath == "/";
    }

    protected override async void OnFormClosing(FormClosingEventArgs e)
    {
        if (allowClose || browser.CoreWebView2 == null || e.CloseReason == CloseReason.WindowsShutDown)
        {
            base.OnFormClosing(e);
            return;
        }

        e.Cancel = true;
        if (checkingClose) return;
        checkingClose = true;
        try
        {
            string dirty = await browser.ExecuteScriptAsync("Boolean(window.editorHasUnsavedChanges && window.editorHasUnsavedChanges())");
            if (dirty == "true" && MessageBox.Show(this, "当前文章有未保存的修改。确定关闭写作台？",
                Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes)
                return;
        }
        catch (InvalidOperationException)
        {
            if (IsDisposed) return;
        }
        finally
        {
            checkingClose = false;
        }
        allowClose = true;
        Close();
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        browser.Dispose();
        if (backend != null)
        {
            try
            {
                if (!backend.HasExited)
                {
                    backend.StandardInput.Close();
                    if (!backend.WaitForExit(1000)) backend.Kill();
                }
            }
            catch (InvalidOperationException) { }
            finally { backend.Dispose(); }
        }
        base.OnFormClosed(e);
    }
}
