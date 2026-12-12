using System;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using Windows.Globalization;
using Windows.Media.SpeechRecognition;

internal static class IrisNativeWake
{
    private const string WakeWord = "\u00CDris";

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);

    [DllImport("user32.dll")]
    private static extern bool CloseDesktop(IntPtr desktop);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool GetUserObjectInformation(IntPtr desktop, int index, StringBuilder name, uint size, out uint needed);

    private static bool IsUnlockedDesktop()
    {
        var desktop = OpenInputDesktop(0, false, 0x0001); // DESKTOP_READOBJECTS
        if (desktop == IntPtr.Zero)
            return false;
        try
        {
            var name = new StringBuilder(256);
            uint needed;
            return GetUserObjectInformation(desktop, 2, name, (uint)name.Capacity * 2, out needed)
                && String.Equals(name.ToString(), "Default", StringComparison.OrdinalIgnoreCase);
        }
        finally { CloseDesktop(desktop); }
    }

    [MTAThread]
    private static int Main(string[] args)
    {
        if (args.Length != 1 || (args[0] != "--self-test" && args[0] != "--listen"))
            return 2;

        // Runs without constructing a recognizer or opening any audio endpoint.
        if (args[0] == "--self-test")
            return IsWakeWord("I\u0301RIS") && !IsWakeWord("Pires") && !IsWakeWord("arco-\u00EDris") &&
                !IsWakeWord(null) && !IsWakeWord("Iris Maria") ? 0 : 1;

        try
        {
            return RunAsync().GetAwaiter().GetResult();
        }
        catch (Exception error)
        {
            // The protocol never includes audio, transcripts or account details.
            var source = error.GetBaseException();
            Console.WriteLine("ERROR HRESULT_" + unchecked((uint)source.HResult).ToString("X8"));
            return 1;
        }
    }

    private static readonly MethodInfo ConvertOperation = typeof(WindowsRuntimeSystemExtensions).GetMethods().Single(method =>
        method.Name == "AsTask" && method.IsGenericMethod && method.GetParameters().Length == 1 &&
        method.GetParameters()[0].ParameterType.Name == "IAsyncOperation`1");

    private static Task<T> AsTask<T>(object operation)
    {
        return (Task<T>)ConvertOperation.MakeGenericMethod(typeof(T)).Invoke(null, new[] { operation });
    }

    private static bool IsWakeWord(string text)
    {
        return String.Equals(text == null ? null : text.Trim().Normalize(), WakeWord, StringComparison.OrdinalIgnoreCase);
    }

    private static async Task<int> RunAsync()
    {
        if (!IsUnlockedDesktop())
        {
            Console.WriteLine("PAUSE");
            return 0;
        }
        if (!SpeechRecognizer.SupportedGrammarLanguages.Any(language => language.LanguageTag == "pt-BR"))
            return Fail("NO_PORTUGUESE_GRAMMAR");

        using (var recognizer = new SpeechRecognizer(new Language("pt-BR")))
        {
            recognizer.Constraints.Add(new SpeechRecognitionListConstraint(new[] { WakeWord }));
            var compilation = await AsTask<SpeechRecognitionCompilationResult>(recognizer.CompileConstraintsAsync());
            if (compilation.Status != SpeechRecognitionResultStatus.Success)
                return Fail("GRAMMAR_" + compilation.Status);

            if (!IsUnlockedDesktop())
            {
                Console.WriteLine("PAUSE");
                return 0;
            }
            // Closing the private control pipe, including when the parent exits,
            // stops the session; no use of dictation or web recognition.
            var stop = Task.Run(() => Console.ReadLine());
            var activated = false;
            var deviceRetries = 0;
            while (!stop.IsCompleted && IsUnlockedDesktop())
            {
                var operation = recognizer.RecognizeAsync();
                var recognition = AsTask<SpeechRecognitionResult>(operation);
                if (!activated)
                {
                    // Do not report READY when the call immediately failed to open audio.
                    await Task.WhenAny(recognition, stop, Task.Delay(250));
                    if (!recognition.IsCompleted && !stop.IsCompleted)
                    {
                        Console.WriteLine("READY");
                        activated = true;
                    }
                }
                while (!recognition.IsCompleted && !stop.IsCompleted && IsUnlockedDesktop())
                    await Task.WhenAny(recognition, stop, Task.Delay(250));

                if (stop.IsCompleted || !IsUnlockedDesktop())
                {
                    operation.Cancel();
                    if (!stop.IsCompleted)
                        Console.WriteLine("PAUSE");
                    return 0;
                }

                var result = await recognition;
                if (result.Status != SpeechRecognitionResultStatus.MicrophoneUnavailable)
                    deviceRetries = 0;
                switch (result.Status)
                {
                    case SpeechRecognitionResultStatus.Success:
                        if (result.Confidence == SpeechRecognitionConfidence.High &&
                            IsWakeWord(result.Text))
                        {
                            // Disposal happens before signaling the tray.
                            goto Wake;
                        }
                        break;
                    case SpeechRecognitionResultStatus.TimeoutExceeded:
                    case SpeechRecognitionResultStatus.PauseLimitExceeded:
                    case SpeechRecognitionResultStatus.AudioQualityFailure:
                        break;
                    case SpeechRecognitionResultStatus.MicrophoneUnavailable:
                        // The foreground recognizer may still be releasing the shared device.
                        if (++deviceRetries > 3)
                            return Fail("RESULT_MicrophoneUnavailable");
                        await Task.WhenAny(Task.Delay(500 * deviceRetries), stop);
                        break;
                    default:
                        return Fail("RESULT_" + result.Status);
                }
                await Task.WhenAny(Task.Delay(150), stop);
            }
            if (!stop.IsCompleted)
                Console.WriteLine("PAUSE");
            return 0;
        }

    Wake:
        Console.WriteLine("WAKE");
        return 0;
    }

    private static int Fail(string code)
    {
        Console.WriteLine("ERROR " + code);
        return 1;
    }
}
