import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from backend.app.services.gemini import generate_grounded_answer


class GeminiAnswerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.source = {
            "document_id": 41,
            "document_name": "guide.pdf",
            "page_number": 3,
            "excerpt": "The project should prioritize its critical path.",
            "context": "The project should prioritize its critical path.",
        }
        self.client = SimpleNamespace(
            models=SimpleNamespace(
                generate_content=Mock(
                    return_value=SimpleNamespace(
                        text=json.dumps(
                            {
                                "quotes": [
                                    {
                                        "source_index": 0,
                                        "quote": "The project should prioritize its critical path.",
                                    }
                                ]
                            }
                        )
                    )
                )
            ),
            close=Mock(),
        )
        self.genai = SimpleNamespace(Client=Mock(return_value=self.client))
        self.types = SimpleNamespace(
            HttpOptions=Mock(side_effect=lambda **kwargs: kwargs),
            GenerateContentConfig=Mock(side_effect=lambda **kwargs: kwargs),
        )
        self.sdk_patch = patch(
            "backend.app.services.gemini._load_sdk",
            return_value=(self.genai, self.types),
        )
        self.sdk_patch.start()
        self.addCleanup(self.sdk_patch.stop)

    def test_selects_only_verbatim_quotes_and_returns_source_reference(self) -> None:
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}, clear=False):
            answer = generate_grounded_answer(
                "What should the project prioritize?",
                [self.source],
            )

        self.assertIsNotNone(answer)
        assert answer is not None
        self.assertEqual(answer.source_indexes, (0,))
        self.assertIn(self.source["context"], answer.answer)
        self.assertIn("guide.pdf, page 3, document 41", answer.answer)
        self.genai.Client.assert_called_once()
        self.assertEqual(
            self.genai.Client.call_args.kwargs["api_key"],
            "test-key",
        )
        self.assertEqual(
            self.genai.Client.call_args.kwargs["http_options"],
            {"timeout": 15000},
        )
        self.client.close.assert_called_once()

    def test_rejects_quotes_not_found_verbatim_in_retrieved_context(self) -> None:
        self.client.models.generate_content.return_value.text = json.dumps(
            {
                "quotes": [
                    {
                        "source_index": 0,
                        "quote": "The project should prioritize the budget.",
                    }
                ]
            }
        )
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}, clear=False):
            answer = generate_grounded_answer("What is the priority?", [self.source])
        self.assertIsNone(answer)

    def test_rejects_quotes_outside_the_public_source_excerpt(self) -> None:
        self.source["excerpt"] = "The project should prioritize"
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}, clear=False):
            answer = generate_grounded_answer(
                "What should the project prioritize?",
                [self.source],
            )
        self.assertIsNone(answer)

    def test_valid_empty_quotes_produce_an_abstention(self) -> None:
        self.client.models.generate_content.return_value.text = '{"quotes":[]}'
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}, clear=False):
            answer = generate_grounded_answer("Unsupported question", [self.source])
        self.assertIsNotNone(answer)
        assert answer is not None
        self.assertEqual(answer.answer, "")
        self.assertEqual(answer.source_indexes, ())

    def test_missing_key_skips_sdk_and_uses_fallback_signal(self) -> None:
        with patch.dict(os.environ, {}, clear=True):
            answer = generate_grounded_answer("Question", [self.source])
        self.assertIsNone(answer)
        self.genai.Client.assert_not_called()

    def test_request_timeout_is_logged_without_error_details(self) -> None:
        self.client.models.generate_content.side_effect = TimeoutError(
            "question and key must not be logged"
        )
        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}, clear=False),
            self.assertLogs("backend.app.services.gemini", level="WARNING") as logs,
        ):
            answer = generate_grounded_answer("Question", [self.source])
        self.assertIsNone(answer)
        self.assertEqual(logs.records[0].error_type, "TimeoutError")
        self.assertNotIn(
            "question and key",
            " ".join(record.getMessage() for record in logs.records),
        )

    def test_response_property_errors_fall_back_without_logging_details(self) -> None:
        class BrokenResponse:
            @property
            def text(self) -> str:
                raise RuntimeError("private response details")

        self.client.models.generate_content.return_value = BrokenResponse()
        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}, clear=False),
            self.assertLogs("backend.app.services.gemini", level="WARNING") as logs,
        ):
            answer = generate_grounded_answer("Question", [self.source])
        self.assertIsNone(answer)
        self.assertEqual(logs.records[0].error_type, "RuntimeError")
        self.assertNotIn(
            "private response details",
            " ".join(record.getMessage() for record in logs.records),
        )

    def test_invalid_json_produces_fallback_signal(self) -> None:
        self.client.models.generate_content.return_value.text = "not json"
        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "test-key"}, clear=False),
            self.assertLogs("backend.app.services.gemini", level="WARNING"),
        ):
            answer = generate_grounded_answer("Question", [self.source])
        self.assertIsNone(answer)


if __name__ == "__main__":
    unittest.main()
