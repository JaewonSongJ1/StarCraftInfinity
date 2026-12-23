namespace ScxTool;

/// <summary>
/// How long a briefing line stays (T083): 2.5 seconds and 70 ms a character, at least 3 and at most 8 seconds.
/// Subtitle guides ask about 12 characters a second for adult readers; a line of the most characters
/// (BriefingDirector.MaxLineChars, 95) gets 8 seconds, about 12 a second, and a short line 3 seconds.
/// The speaker's name before the line ("\x07Name: \x04") is not counted; colour codes are not either.
/// </summary>
public static class BriefingTiming
{
    public const int BaseMs = 2500, PerCharMs = 70, MinMs = 3000, MaxMs = 8000;

    /// <summary>The characters a player reads in a line: after the speaker's name, without control codes.</summary>
    public static int ReadChars(string? subtitle)
    {
        string s = subtitle ?? "";
        int mark = s.IndexOf('\x04');
        if (mark >= 0 && s.IndexOf('\x07') == 0) s = s[(mark + 1)..];
        return s.Count(c => c >= ' ');
    }

    public static uint ReadingMs(string? subtitle) => (uint)Math.Clamp(BaseMs + ReadChars(subtitle) * PerCharMs, MinMs, MaxMs);
}
