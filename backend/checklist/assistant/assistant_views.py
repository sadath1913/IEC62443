
"""
API views for the ICAT rule-based assistant.
"""

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status

from .assistant_logic import (
    get_assistant_response,
    get_suggested_questions,
)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def assistant_ask_view(request):
    """
    Answer a user question using the rule-based assistant.

    Request:
        {
            "question": "How can I see conducted audits?"
        }
    """
    question = request.data.get("question", "")

    if not isinstance(question, str) or not question.strip():
        return Response(
            {
                "success": False,
                "message": "Please enter a question."
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    question = question.strip()

    if len(question) > 500:
        return Response(
            {
                "success": False,
                "message": "The question must not exceed 500 characters."
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    result = get_assistant_response(question)

    return Response(result, status=status.HTTP_200_OK)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def assistant_suggestions_view(request):
    """
    Return suggested questions to display when the assistant opens.
    """
    suggestions = get_suggested_questions()

    return Response(
        {
            "success": True,
            "suggestions": suggestions,
        },
        status=status.HTTP_200_OK,
    )
