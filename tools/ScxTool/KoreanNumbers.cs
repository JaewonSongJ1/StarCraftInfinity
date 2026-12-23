using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace ScxTool;

/// <summary>
/// Times in briefing lines written with Korean number words, turned into digits (T082): the voice read "6분" written
/// as "여섯 분" as "six persons". Caught: a number word before 분 (minutes), 시간 (hours) or 초 (seconds), as in
/// "여섯 분 뒤", "세 분 간격", "삼 분마다", "육 분 후", "십팔 분", "두 시간", "삼십 초". "세 분" meaning three people
/// ("세 분 모두 들어오셨습니다") is left alone: a native number before 분, or a one-syllable sino number that is also a
/// word (이 분 = this person), counts as minutes only when a time word follows (뒤, 후, 간격, 마다, 안, 동안, 이내, 만에, 남았, 전, 째).
/// </summary>
public static class KoreanNumbers
{
    private static readonly Dictionary<string, int> Native = new()
    {
        ["한"] = 1, ["두"] = 2, ["세"] = 3, ["석"] = 3, ["네"] = 4, ["넉"] = 4, ["다섯"] = 5, ["여섯"] = 6, ["일곱"] = 7, ["여덟"] = 8, ["아홉"] = 9,
        ["열"] = 10, ["스무"] = 20, ["스물"] = 20, ["서른"] = 30, ["마흔"] = 40, ["쉰"] = 50
    };
    private static readonly Dictionary<char, int> SinoDigit = new()
    {
        ['일'] = 1, ['이'] = 2, ['삼'] = 3, ['사'] = 4, ['오'] = 5, ['육'] = 6, ['칠'] = 7, ['팔'] = 8, ['구'] = 9
    };

    // native: tens (열, 스물/스무, 서른, 마흔, 쉰) then an optional unit (한, 두, 세 ... 아홉), or a unit alone
    private const string NativeTens = "열|스물|스무|서른|마흔|쉰";
    private const string NativeUnits = "한|두|세|석|네|넉|다섯|여섯|일곱|여덟|아홉";
    private static readonly string NativeNumber = $"(?:(?:{NativeTens})(?:{NativeUnits})?|(?:{NativeUnits}))";
    // sino: up to 99 (십, 이십, 십오, 삼십오 ...) or a digit alone
    private const string SinoNumber = "(?:[이삼사오육칠팔구]?십[일이삼사오육칠팔구]?|[일이삼사오육칠팔구])";
    // (안, 전, 후 only as words of their own: not 안녕, 전투, 후퇴)
    private const string TimeWords = "뒤|후(?=에|로|[^가-힣]|$)|간격|마다|안(?=에|으로|[^가-힣]|$)|동안|이내|만에|남았|남은|전(?=에|까지|[^가-힣]|$)|째|가량|정도";

    // (?<![가-힣]) keeps the number a word of its own ("가세 분" is not 3 minutes)
    private static readonly Regex Minutes = new(
        $@"(?<![가-힣0-9])(?<num>{SinoNumber}|{NativeNumber})\s?(?<unit>분|시간|초)(?=(?<sp>\s?)(?<next>{TimeWords})|(?<rest>))",
        RegexOptions.Compiled);

    /// <summary>The value of a Korean number word (native or sino, up to 99); null when it is not one.</summary>
    public static int? Value(string word)
    {
        if (Native.TryGetValue(word, out int n)) return n;
        foreach (var tens in new[] { "열", "스물", "스무", "서른", "마흔", "쉰" })
            if (word.StartsWith(tens) && word.Length > tens.Length && Native.TryGetValue(word[tens.Length..], out int u) && u < 10)
                return Native[tens] + u;
        int s = word.IndexOf('십');
        if (s < 0) return word.Length == 1 && SinoDigit.TryGetValue(word[0], out int d) ? d : null;
        int t = s == 0 ? 1 : word.Length > 0 && SinoDigit.TryGetValue(word[0], out int a) && s == 1 ? a : -1;
        int o = s == word.Length - 1 ? 0 : s == word.Length - 2 && SinoDigit.TryGetValue(word[^1], out int b) ? b : -1;
        return t < 0 || o < 0 ? null : t * 10 + o;
    }

    private static bool IsNative(string word) => Regex.IsMatch(word, $"^{NativeNumber}$");

    /// <summary>
    /// The line with its times in digits ("여섯 분 뒤" → "6분 뒤", "두 시간" → "2시간", "십팔 분" → "18분"); count is how
    /// many were changed. People ("세 분 모두", "이 분이") stay as they are.
    /// </summary>
    public static string Digits(string line, out int count)
    {
        int n = 0;
        string result = Minutes.Replace(line ?? "", m =>
        {
            string num = m.Groups["num"].Value, unit = m.Groups["unit"].Value;
            bool timeWord = m.Groups["next"].Success;
            // 분 after a native number, or after a sino digit that is also a word (일, 이, 사, 오, 구): minutes only before a time word
            bool ambiguous = unit == "분" && (IsNative(num) || num is "일" or "이" or "사" or "오" or "구");
            // 시간 after 이 (this time) and 초 after a native number: only before a time word too
            if ((unit == "시간" && num == "이") || (unit == "초" && IsNative(num))) ambiguous = true;
            if (ambiguous && !timeWord) return m.Value;
            if (Value(num) is not int v) return m.Value;
            n++;
            return $"{v}{unit}";
        });
        count = n;
        return result;
    }

    /// <summary>Whether a line still has a time written with Korean number words (what <see cref="Digits"/> would change).</summary>
    public static bool HasWordTime(string line)
    {
        Digits(line, out int c);
        return c > 0;
    }
}
