"""Korean particles after a name ("파르코는", "라멘집은"), as the screen's lib/josa does."""


def _has_final(word: str) -> bool | None:
    """Whether the last letter ends in a consonant (받침); None when it is not Hangul."""
    for ch in reversed(word.strip()):
        if "가" <= ch <= "힣":
            return (ord(ch) - 0xAC00) % 28 != 0
        if ch.isalnum():
            return None
    return None


def with_josa(word: str, pair: str) -> str:
    """`pair` is "은/는", "이/가", "을/를" or "과/와": the first after a 받침. Not Hangul: both."""
    after_final, after_vowel = pair.split("/")
    final = _has_final(word)
    if final is None:
        return f"{word}{after_final}({after_vowel})"
    return f"{word}{after_final if final else after_vowel}"
