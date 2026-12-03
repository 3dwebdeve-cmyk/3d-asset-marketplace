"""Oversized request bodies are refused before anything reads them (config.body_limit)."""

from django.conf import settings
from django.http import HttpResponse
from django.test import RequestFactory, SimpleTestCase

from config.body_limit import MAX_NON_UPLOAD_BODY_BYTES, BodySizeLimitMiddleware

TOO_BIG = str(MAX_NON_UPLOAD_BODY_BYTES + 1)


class _UnreadableStream:
    """Fails the test if the middleware tries to read the body."""

    def read(self, *args, **kwargs):
        raise AssertionError("the body must not be read")

    readline = read


def _view(request):
    return HttpResponse("reached the view")


class BodySizeLimitMiddlewareTests(SimpleTestCase):
    def setUp(self):
        self.middleware = BodySizeLimitMiddleware(_view)
        self.factory = RequestFactory()

    def _json(self, *, length: str | None = None, body: str = '{"email": "a@example.com"}'):
        request = self.factory.post("/api/v1/auth/login/", data=body, content_type="application/json")
        if length is not None:
            request.META["CONTENT_LENGTH"] = length
        return request

    def test_too_large_json_is_refused_without_reading_the_body(self):
        request = self._json(length=TOO_BIG)
        request._stream = _UnreadableStream()

        response = self.middleware(request)

        self.assertEqual(response.status_code, 413)
        self.assertJSONEqual(
            response.content, {"detail": "Request body is too large.", "code": "body_too_large"}
        )

    def test_body_at_the_limit_passes(self):
        response = self.middleware(self._json(length=str(MAX_NON_UPLOAD_BODY_BYTES)))
        self.assertEqual(response.status_code, 200)

    def test_normal_json_passes(self):
        response = self.middleware(self._json())
        self.assertEqual(response.content, b"reached the view")

    def test_missing_or_unreadable_length_passes(self):
        # DRF treats a body without a usable Content-Length as empty, so nothing is parsed.
        for length in ("", "not-a-number"):
            with self.subTest(length=length):
                self.assertEqual(self.middleware(self._json(length=length)).status_code, 200)

    def test_other_non_upload_types_are_limited_too(self):
        for content_type in ("text/plain", "application/x-www-form-urlencoded", ""):
            with self.subTest(content_type=content_type):
                request = self.factory.post("/api/v1/contact/", data="x", content_type=content_type)
                request.META["CONTENT_LENGTH"] = TOO_BIG
                self.assertEqual(self.middleware(request).status_code, 413)

    def test_file_uploads_keep_their_own_limits(self):
        request = self.factory.post(
            "/api/v1/auth/me/avatar/", data="x", content_type="multipart/form-data; boundary=x"
        )
        request.META["CONTENT_LENGTH"] = TOO_BIG
        self.assertEqual(self.middleware(request).status_code, 200)


class BodySizeLimitStackTests(SimpleTestCase):
    def test_sign_in_answers_413_through_the_real_middleware_stack(self):
        response = self.client.post(
            "/api/v1/auth/login/",
            data='{"email": "a@example.com", "password": "x"}',
            content_type="application/json",
            CONTENT_LENGTH=TOO_BIG,
        )

        self.assertEqual(response.status_code, 413)
        self.assertEqual(response.json()["code"], "body_too_large")
        # Outer layers still add their headers to the refusal.
        self.assertEqual(response["X-Content-Type-Options"], "nosniff")

    def test_runs_before_every_layer_that_could_read_the_body(self):
        order = list(settings.MIDDLEWARE)
        limit = order.index("config.body_limit.BodySizeLimitMiddleware")
        for later in (
            "django.contrib.sessions.middleware.SessionMiddleware",
            "django.middleware.csrf.CsrfViewMiddleware",
            "django.contrib.auth.middleware.AuthenticationMiddleware",
        ):
            with self.subTest(later=later):
                self.assertLess(limit, order.index(later))
        # Still inside the edge check, so EDGE_REQUIRE refuses direct calls first.
        self.assertGreater(limit, order.index("config.edge.TrustedEdgeMiddleware"))
