namespace ScxTool;

/// <summary>
/// How long a briefing line stays (T083): 2.5 seconds and 70 ms a character, at least 3 and at most 20 seconds.
/// Subtitle guides ask about 12 characters a second for adult readers; a 95-character line gets 9 seconds and a
/// short line 3 seconds. Since T086 one speaker's turn is one line of up to 250 characters
/// (ConferenceDirector.MaxLineChars), which gets the most, 20 seconds (T083 had 8 for its 95-character lines).
/// The speaker's name before the line ("\x07Name: \x04") is not counted; colour codes are not either.
/// </summary>
public static class BriefingTiming
{
    public const int BaseMs = 2500, PerCharMs = 70, MinMs = 3000, MaxMs = 20000;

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
