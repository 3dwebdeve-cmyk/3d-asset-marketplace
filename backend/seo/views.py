"""SEO console API (``/api/v1/seo/``).

Every view needs ``IsSeoEditor`` (SEO Editors and Administrators). The whole prefix sits behind
the SEO office-IP lock (``SEO_CONSOLE_ALLOWED_IPS``, ``config.admin_lock``).
"""

from __future__ import annotations

from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsSeoEditor
from accounts.serializers import UserResponseSerializer


class SeoCurrentUserView(APIView):
    """Session probe for the SEO console shell (``/console/seo``)."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        return Response(UserResponseSerializer(request.user).data, status=status.HTTP_200_OK)
