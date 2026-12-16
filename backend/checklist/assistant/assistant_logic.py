
"""Deterministic question matching for the ICAT rule-based assistant."""

import re
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Tuple

from .assistant_data import ASSISTANT_FALLBACK, ASSISTANT_INTENTS


STOP_WORDS = {
    "a", "an", "the", "is", "are", "am", "was", "were", "be", "been", "being",
    "do", "does", "did", "can", "could", "would", "should", "will", "i", "we",
    "you", "my", "our", "your", "me", "us", "to", "for", "of", "in", "on",
    "at", "with", "and", "or", "how", "what", "where", "when", "why", "which",
    "who", "it", "this", "that", "from", "there", "here", "please", "tell", "show",
    "explain", "about", "want", "know", "get", "see", "much", "many", "have", "has",
}

NORMALIZATION_ALIASES = {
    "finalize": "finalise",
    "finalized": "finalised",
    "assessment": "audit",
    "assessments": "audits",
    "partially": "partial",
    "not applicable": "na",
    "n a": "na",
    "securitylevel": "security level",
    "maturitylevel": "maturity level",
    "sl t": "slt",
    "sl a": "sla",
    "sl c": "slc",
}


def normalize_text(value: str) -> str:
    """Normalize user text while preserving meaningful alphanumeric terms."""
    text = str(value or "").lower().strip()
    text = text.replace("62443", " 62443 ")
    text = re.sub(r"[^a-z0-9]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip()

    for source, target in NORMALIZATION_ALIASES.items():
        text = re.sub(rf"\b{re.escape(source)}\b", target, text)

    return text


def _tokens(text: str) -> set:
    return {
        token
        for token in normalize_text(text).split()
        if token not in STOP_WORDS and len(token) > 1
    }


def _phrase_score(question: str, phrase: str) -> float:
    """Return a strong score for a complete normalized phrase occurrence."""
    phrase_norm = normalize_text(phrase)

    if not phrase_norm:
        return 0.0

    if question == phrase_norm:
        return 1.0

    if f" {phrase_norm} " in f" {question} ":
        return 0.92 if len(phrase_norm.split()) > 1 else 0.72

    return 0.0


def _similarity_score(question: str, phrase: str) -> float:
    phrase_norm = normalize_text(phrase)

    if not phrase_norm:
        return 0.0

    return SequenceMatcher(None, question, phrase_norm).ratio()


def score_intent(user_question: str, intent: Dict[str, Any]) -> float:
    """Score one intent using phrase, token overlap and fuzzy similarity."""
    question = normalize_text(user_question)
    q_tokens = _tokens(question)

    if not question:
        return 0.0

    best_question_phrase = 0.0

    for variant in intent.get("questions", []):
        best_question_phrase = max(
            best_question_phrase,
            _phrase_score(question, variant)
        )

        best_question_phrase = max(
            best_question_phrase,
            _similarity_score(question, variant) * 0.78
        )

    keyword_scores: List[float] = []
    matched_keyword_count = 0

    for keyword in intent.get("keywords", []):
        phrase_match = _phrase_score(question, keyword)
        keyword_tokens = _tokens(keyword)

        overlap = (
            len(q_tokens & keyword_tokens) / max(len(keyword_tokens), 1)
            if keyword_tokens else 0.0
        )

        score = max(phrase_match, overlap * 0.68)

        if score > 0:
            matched_keyword_count += 1
            keyword_scores.append(score)

    keyword_component = min(
        sum(sorted(keyword_scores, reverse=True)[:4]) / 3.0,
        0.72
    )

    intent_tokens = set()

    for variant in intent.get("questions", []):
        intent_tokens.update(_tokens(variant))

    token_component = 0.0

    if q_tokens and intent_tokens:
        token_component = len(q_tokens & intent_tokens) / len(q_tokens)

    score = max(
        best_question_phrase,
        keyword_component * 0.72 + token_component * 0.28
    )

    if matched_keyword_count >= 2:
        score += 0.04

    return min(score, 1.0)


def find_best_intent(
    user_question: str,
    threshold: float = 0.34,
    ambiguity_margin: float = 0.07
) -> Tuple[Optional[Dict[str, Any]], float, bool]:
    """
    Return (intent, score, ambiguous).

    Low-confidence or ambiguous matches return None.
    """
    ranked = sorted(
        (
            (score_intent(user_question, intent), intent)
            for intent in ASSISTANT_INTENTS
        ),
        key=lambda item: item[0],
        reverse=True
    )

    if not ranked or ranked[0][0] < threshold:
        return None, ranked[0][0] if ranked else 0.0, False

    best_score, best_intent = ranked[0]

    if (
        len(ranked) > 1
        and best_score - ranked[1][0] < ambiguity_margin
    ):
        return None, best_score, True

    return best_intent, best_score, False


def get_assistant_response(user_question: str) -> Dict[str, Any]:
    """Build a JSON-serializable response for the API view."""
    intent, confidence, ambiguous = find_best_intent(user_question)

    if intent is None:
        fallback = dict(ASSISTANT_FALLBACK)
        fallback["steps"] = list(
            ASSISTANT_FALLBACK.get("steps", [])
        )

        fallback.update({
            "success": True,
            "matched": False,
            "ambiguous": ambiguous,
            "intent": None,
            "category": None,
            "confidence": round(confidence, 3),
            "suggestions": get_suggested_questions(),
        })

        return fallback

    response = {
        "success": True,
        "matched": True,
        "ambiguous": False,
        "intent": intent["id"],
        "category": intent.get("category"),
        "confidence": round(confidence, 3),
        "answer": intent["answer"],
        "steps": list(intent.get("steps", [])),
        "navigation": intent.get("navigation"),
    }

    if intent.get("tip"):
        response["tip"] = intent["tip"]

    return response


def get_suggested_questions(limit: int = 6) -> List[Dict[str, str]]:
    """Return a small set of starter prompts for the chat UI."""
    starter_ids = [
        "start_audit",
        "answer_options",
        "upload_evidence",
        "maturity_definition",
        "security_level_definition",
        "export_reports",
    ]

    by_id = {
        item["id"]: item
        for item in ASSISTANT_INTENTS
    }

    suggestions = []

    for intent_id in starter_ids[:limit]:
        item = by_id.get(intent_id)

        if item:
            suggestions.append({
                "intent": item["id"],
                "question": item["questions"][0]
            })

    return suggestions
