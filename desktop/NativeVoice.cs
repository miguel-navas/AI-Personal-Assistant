using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using NAudio.Wave;
using Vosk;

namespace Iris.Desktop;

internal sealed class NativeVoice(CoreWebView2 view, Uri app, Func<bool> foreground) : IDisposable
{
    private static readonly string ModelPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "Iris", "Speech", "vosk-model-small-pt-0.3");
    private readonly string token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
    private readonly Lazy<Task<Model>> model = new(() => Task.Run(() =>
    {
        global::Vosk.Vosk.SetLogLevel(-1);
        return new Model(ModelPath);
    }));

    private CancellationTokenSource? turn;
    private bool disposed;

    public async Task InitializeAsync()
    {
        // Only a trusted click on the existing Falar control can send an unguessable start token.
        await view.AddScriptToExecuteOnDocumentCreatedAsync($$"""
            (() => {
              if (window !== window.top || location.href !== '{{app.AbsoluteUri}}') return;
              const webview = window.chrome.webview;
              const post = webview.postMessage.bind(webview);
              const dispatch = window.dispatchEvent.bind(window);
              const CustomEventType = window.CustomEvent;
              Object.defineProperty(window,'irisNativeVoice', { value: true });
              document.addEventListener('click', e => {
                if (!e.isTrusted) return;
                const button = e.target.closest?.('button#microphone');
                if (button && !button.disabled && !button.hidden) post('start:{{token}}');
              }, true);
              addEventListener('iris-native-voice-cancel', () => post('cancel:{{token}}'));
              webview.addEventListener('message', ({ data }) => {
                if (data?.kind === 'iris-native-voice') dispatch(new CustomEventType(data.kind, { detail: data }));
              });
            })();
            """);
        view.WebMessageReceived += MessageReceived;
        view.NavigationStarting += NavigationStarting;
    }

    private void NavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e) => Cancel();

    private async void MessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (disposed || e.Source != app.AbsoluteUri)
            return;

        string message;
        try { message = e.TryGetWebMessageAsString(); }
        catch (ArgumentException) { return; }
        if (message == "cancel:" + token)
        {
            Cancel();
            return;
        }

        if (message != "start:" + token || !foreground())
            return;

        if (turn is not null)
        {
            Cancel();
            return;
        }

        if (!Directory.Exists(ModelPath))
        {
            Status("ended", "O pacote local de ditado em português não está preparado. Você pode digitar.");
            return;
        }

        using var session = new CancellationTokenSource();
        turn = session;
        try
        {
            Status("preparing", "Preparando o reconhecimento local em português.");
            var loaded = await model.Value;
            if (session.IsCancellationRequested || !foreground())
                return;
            using var recognizer = new VoskRecognizer(loaded, 16000);
            using var microphone = new WaveInEvent
            {
                WaveFormat = new WaveFormat(16000, 16, 1),
                DeviceNumber = -1
            };
            var complete = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
            void StopCapture()
            {
                try { microphone.StopRecording(); }
                catch (Exception error) { complete.TrySetException(error); }
            }
            string? heard = null;
            Exception? decoderError = null;
            microphone.DataAvailable += (_, audio) =>
            {
                if (session.IsCancellationRequested || decoderError is not null || heard is not null)
                    return;
                try
                {
                    if (recognizer.AcceptWaveform(audio.Buffer, audio.BytesRecorded))
                    {
                        var value = ExtractText(recognizer.Result());
                        if (value.Length > 0)
                        {
                            heard = value;
                            StopCapture();
                        }
                    }
                }
                catch (Exception ex)
                {
                    decoderError = ex;
                    StopCapture();
                }
            };
            microphone.RecordingStopped += (_, recording) =>
            {
                if (session.IsCancellationRequested)
                    complete.TrySetResult("");
                else if ((recording.Exception ?? decoderError) is { } error)
                    complete.TrySetException(error);
                else
                {
                    try { complete.TrySetResult(heard ?? ExtractText(recognizer.FinalResult())); }
                    catch (Exception decodeError) { complete.TrySetException(decodeError); }
                }
            };

            microphone.StartRecording();
            using var cancel = session.Token.Register(StopCapture);
            using var limit = new System.Windows.Forms.Timer { Interval = 15000 };
            limit.Tick += (_, _) =>
            {
                limit.Stop();
                StopCapture();
            };
            limit.Start();
            Status("listening");
            var text = await complete.Task;
            if (!session.IsCancellationRequested && foreground())
                Status(text.Length > 0 ? "result" : "ended", text.Length > 0 ? text : "Não ouvi uma frase. Tente novamente.");
        }
        catch (Exception)
        {
            if (!session.IsCancellationRequested)
                Status("ended", "Não consegui abrir o microfone ou o ditado local. Você pode digitar.");
        }
        finally
        {
            turn = null;
            if (disposed && model.IsValueCreated && model.Value.IsCompletedSuccessfully)
                model.Value.Result.Dispose();
        }
    }

    public void Cancel()
    {
        if (turn is not { IsCancellationRequested: false } current)
            return;
        current.Cancel();
        Status("ended", "Escuta cancelada.");
    }

    private void Status(string state, string? text = null)
    {
        if (!disposed && view.Source == app.AbsoluteUri)
            view.PostWebMessageAsJson(JsonSerializer.Serialize(new { kind = "iris-native-voice", state, text }));
    }

    internal static string ExtractText(string result)
    {
        using var json = JsonDocument.Parse(result);
        return json.RootElement.GetProperty("text").GetString()?.Trim() ?? "";
    }

    public void Dispose()
    {
        disposed = true;
        Cancel();
        view.WebMessageReceived -= MessageReceived;
        view.NavigationStarting -= NavigationStarting;
        if (turn is null && model.IsValueCreated && model.Value.IsCompletedSuccessfully)
            model.Value.Result.Dispose();
    }
}
