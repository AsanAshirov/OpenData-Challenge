"""Shared helpers for building census-keyed district boundaries."""
import re
import unicodedata

# geoBoundaries ADM1 shapeISO -> census region_index
ISO_TO_REGION = {
    "UZ-QR": 1, "UZ-AN": 2, "UZ-BU": 3, "UZ-JI": 4, "UZ-QA": 5, "UZ-NW": 6,
    "UZ-NG": 7, "UZ-SA": 8, "UZ-SU": 9, "UZ-SI": 10, "UZ-TO": 11, "UZ-FA": 12,
    "UZ-XO": 13, "UZ-TK": 14,
}

CYR = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo", "ж": "j",
    "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o",
    "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "х": "x", "ц": "ts",
    "ч": "ch", "ш": "sh", "щ": "sh", "ъ": "", "ы": "i", "ь": "", "э": "e", "ю": "yu",
    "я": "ya", "ў": "o", "қ": "q", "ғ": "g", "ҳ": "h",
}

STOP = re.compile(
    r"\b(tumani|tuman|shahri|shahar|shahar|district|distric|city|rayoni|rayon|rayony|"
    r"район|районы|город|г|qalasi|hakimiyati|hokimiyati|gorhokimiyat|горхокимият|"
    r"region|viloyati)\b"
)


def translit(s: str) -> str:
    s = unicodedata.normalize("NFC", s.lower())
    return "".join(CYR.get(ch, ch) for ch in s)


def norm(s: str) -> str:
    """Loose phonetic key: handles uz-latin apostrophes, ru/uz spellings."""
    if s is None:
        return ""
    s = translit(str(s))
    s = unicodedata.normalize("NFKD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"[ʻʼ'’`‘´\"]", "", s)
    s = re.sub(r"[^a-z ]", " ", s)
    s = STOP.sub(" ", s)
    # strip Russian adjectival endings (Амударьинский -> amudarin)
    s = re.sub(r"(skiy|skii|skij|iyskiy|inskiy)\b", "", s)
    s = re.sub(r"\s+", "", s)
    for a, b in [("dzh", "j"), ("dj", "j"), ("zh", "j"), ("kh", "h"), ("x", "h"),
                 ("q", "k"), ("gh", "g"), ("ts", "s"), ("yo", "e"), ("ya", "a"),
                 ("yu", "u"), ("iy", "i"), ("y", "i"), ("w", "v")]:
        s = s.replace(a, b)
    # Uzbek o ~ Russian a, o'/u
    s = s.replace("o", "a").replace("u", "a").replace("e", "i")
    s = re.sub(r"(.)\1+", r"\1", s)
    return s
