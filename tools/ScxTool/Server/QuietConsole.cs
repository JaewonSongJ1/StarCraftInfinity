using System;
using System.IO;
using System.Text;
using System.Threading;

namespace ScxTool;

/// <summary>
/// T182 review: the builder's step log silenced for one request only. Swapping Console.Out (SetOut(Null), then back)
/// lost the server log for good when two requests overlapped: the later one kept Null as "the one before". Console.Out
/// is now, once, a writer that passes everything on unless the current request (its async flow) asked for quiet.
/// </summary>
public static class QuietConsole
{
    private static readonly AsyncLocal<bool> Quiet = new();
    private static int _installed;

    private sealed class Router : TextWriter
    {
        private readonly TextWriter _inner;
        public Router(TextWriter inner) => _inner = inner;
        public override Encoding Encoding => _inner.Encoding;
        public override void Write(char value) { if (!Quiet.Value) _inner.Write(value); }
        public override void Write(string? value) { if (!Quiet.Value) _inner.Write(value); }
        public override void Write(char[] buffer, int index, int count) { if (!Quiet.Value) _inner.Write(buffer, index, count); }
        public override void WriteLine() { if (!Quiet.Value) _inner.WriteLine(); }
        public override void WriteLine(string? value) { if (!Quiet.Value) _inner.WriteLine(value); }
        public override void Flush() => _inner.Flush();
    }

    private sealed class Scope : IDisposable
    {
        private readonly bool _before;
        public Scope(bool before) => _before = before;
        public void Dispose() => Quiet.Value = _before;
    }

    /// <summary>Quiet until the returned scope is disposed, for this request's flow only; other requests still log.</summary>
    public static IDisposable Begin()
    {
        if (Interlocked.Exchange(ref _installed, 1) == 0)
            Console.SetOut(TextWriter.Synchronized(new Router(Console.Out)));
        bool before = Quiet.Value;
        Quiet.Value = true;
        return new Scope(before);
    }
}
