using System.Security.Principal;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Iris.Desktop;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        var userSid = WindowsIdentity.GetCurrent().User!.Value;
        var eventName = $@"Local\Nivel77.Iris.Desktop.{userSid}";
        using var activation = new EventWaitHandle(false, EventResetMode.AutoReset, eventName, out var first);
        if (!first)
        {
            activation.Set();
            return;
        }

        ApplicationConfiguration.Initialize();
        using var window = new IrisWindow();
        using var timer = new System.Windows.Forms.Timer { Interval = 250 };
        timer.Tick += (_, _) =>
        {
            if (activation.WaitOne(0))
                window.ShowMaximized();
        };
        timer.Start();
        Application.Run(window);
    }
}

internal sealed class IrisWindow : Form
{
    private static readonly Uri AppUri = new("http://127.0.0.1:43177/");
    private NativeVoice? voice;
    private readonly WebView2 browser = new() { Dock = DockStyle.Fill };

    public IrisWindow()
    {
        Text = "Íris";
        WindowState = FormWindowState.Maximized;
        Controls.Add(browser);
        Deactivate += (_, _) => voice?.Cancel();
        FormClosed += (_, _) => voice?.Dispose();
    }

    public void ShowMaximized()
    {
        WindowState = FormWindowState.Maximized;
        Activate();
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Iris", "WebView2");
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: profile);
            if (IsDisposed)
                return;
            await browser.EnsureCoreWebView2Async(environment);
            if (IsDisposed)
                return;

            var core = browser.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = true;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.NavigationStarting += (_, navigation) => navigation.Cancel = !IsLocal(navigation.Uri);
            core.FrameNavigationStarting += (_, navigation) => navigation.Cancel = !IsLocal(navigation.Uri);
            core.NewWindowRequested += (_, request) => request.Handled = true;
            core.DownloadStarting += (_, download) => download.Cancel = true;
            core.PermissionRequested += (_, permission) =>
            {
                permission.SavesInProfile = false;
                permission.State = CoreWebView2PermissionState.Deny;
            };
            voice = new NativeVoice(core, AppUri, () => ActiveForm == this && WindowState != FormWindowState.Minimized);
            await voice.InitializeAsync();
            if (IsDisposed)
                return;

            core.NavigationCompleted += (_, navigation) =>
            {
                if (!navigation.IsSuccess && navigation.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    ShowLocalServerError(core);
            };
            core.Navigate(AppUri.AbsoluteUri);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            ShowStartupError("O componente Microsoft Edge WebView2 Runtime não foi encontrado. A Íris não precisa abrir um navegador, mas precisa desse componente para exibir a interface.");
        }
        catch (Exception)
        {
            ShowStartupError("Não foi possível iniciar a janela da Íris. Feche o aplicativo e tente novamente.");
        }
    }

    private void ShowLocalServerError(CoreWebView2 core)
    {
        if (IsDisposed)
            return;
        var choice = MessageBox.Show(this,
            "Não foi possível acessar a interface local da Íris. Verifique se o serviço local está em execução e tente novamente.",
            Text, MessageBoxButtons.RetryCancel, MessageBoxIcon.Warning);
        if (choice == DialogResult.Retry)
            core.Navigate(AppUri.AbsoluteUri);
        else
            Close();
    }

    private void ShowStartupError(string message)
    {
        if (IsDisposed)
            return;
        MessageBox.Show(this, message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
        Close();
    }

    private static bool IsLocal(string value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri) &&
        uri.Scheme == AppUri.Scheme &&
        uri.Host == AppUri.Host &&
        uri.Port == AppUri.Port &&
        uri.UserInfo.Length == 0;
}
