"""Security regression tests for Section 2.3 (Assessment, Sandbox, Certificate & Partner ECDSA Keys)."""

import asyncio
import sys
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from connectrpc.code import Code
from connectrpc.errors import ConnectError

from src.gen.catalog.v1 import catalog_pb
from src.modules.assessment.application.coding_lab_usecase import CodingLabUseCase
from src.modules.assessment.application.quiz_usecase import QuizUseCase
from src.modules.assessment.infrastructure.sandbox_service import (
    PythonCodeSandboxExecutor,
    validate_code_security,
)
from src.modules.catalog.domain import (
    Course,
    CourseStatus,
    ItemType,
    LearningItem,
    Lesson,
    WeekModule,
)
from src.modules.catalog.presentation.catalog_handler import CatalogHandler
from src.modules.certificate.application.certificate_usecase import CertificateUseCase
from src.modules.certificate.domain import VerifiedCertificate
from src.modules.learning.application.learning_usecase import LearningUseCase
from src.modules.partner.application.partner_usecase import (
    PartnerUseCase,
    _generate_ec_key_pair,
    sign_with_partner_private_key,
)
from src.modules.partner.domain import Partner
from src.shared.auth import CurrentUserContext


@pytest.mark.asyncio
async def test_sandbox_blocks_fake_test_passed_and_dunder_escape():
    # 1. Dunder / builtins escape blocked by AST
    is_safe, err = validate_code_security(
        'getattr(__builtins__, "__import__")("os").system("whoami")'
    )
    assert is_safe is False
    assert "Security Violation" in err

    is_safe2, err2 = validate_code_security("().__class__.__base__.__subclasses__()")
    assert is_safe2 is False
    assert "Security Violation" in err2

    # Traceback frame escape and non-allowlisted stdlib modules must also be blocked
    is_safe3, err3 = validate_code_security(
        "try:\n    1/0\nexcept Exception as e:\n    x = e.__traceback__.tb_frame.f_builtins\n"
    )
    assert is_safe3 is False
    assert "Security Violation" in err3

    is_safe4, err4 = validate_code_security("import codecs\n")
    assert is_safe4 is False
    assert "Security Violation" in err4

    is_safe5, err5 = validate_code_security("x = __file__\n")
    assert is_safe5 is False
    assert "Security Violation" in err5

    # 2. print("TEST_PASSED") must NOT pass a failing assertion
    executor = PythonCodeSandboxExecutor(timeout_seconds=5.0, socket_path="")
    res = await executor.execute_python(
        source_code='def add(a, b):\n    print("TEST_PASSED")\n    return 0\n',
        test_cases=[{"assertion_code": "assert add(2, 3) == 5"}],
    )
    assert res.passed is False
    assert res.passed_test_cases == 0
    assert res.score_percent == 0.0

    # 3. Assertions containing escaped newlines / quotes must not break harness parsing
    res_esc = await executor.execute_python(
        source_code="def count_lines(s):\n    return len(s.splitlines())\n",
        test_cases=[{"assertion_code": 'assert count_lines("a\\nb") == 2'}],
    )
    assert res_esc.passed is True
    assert res_esc.passed_test_cases == 1


@pytest.mark.asyncio
async def test_coding_lab_handles_falsy_expected_output_and_emits_event():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    mock_repo = AsyncMock()
    mock_repo.get_course_id_by_item_id.return_value = "course_py_1"

    executor = PythonCodeSandboxExecutor(timeout_seconds=5.0, socket_path="")
    uc = CodingLabUseCase(sandbox_executor=executor)

    with (
        patch(
            "src.modules.assessment.application.coding_lab_usecase.async_session_scope",
            mock_scope,
        ),
        patch.object(uc, "_get_repo", new_callable=AsyncMock, return_value=mock_repo),
        patch.object(uc, "_ensure_not_course_staff_for_item", new_callable=AsyncMock),
        patch(
            "src.shared.access_policy.AccessPolicyService.verify_paid_access",
            new_callable=AsyncMock,
            return_value=(True, ""),
        ),
        patch(
            "src.modules.assessment.application.coding_lab_usecase.EventBus.publish",
            new_callable=AsyncMock,
        ) as mock_publish,
    ):
        result = await uc.submit_auto_graded_lab(
            user_id="learner_1",
            item_id="lab_1",
            source_code="def zero(x):\n    return 0\n",
            language="python",
            test_cases=[{"input": "5", "expected_output": 0}],
            preview=False,
        )

    assert result["passed"] is True
    assert result["score_percent"] == 100.0
    mock_publish.assert_awaited_once()
    assert mock_publish.await_args is not None
    published_event = mock_publish.await_args.args[0]
    assert published_event.user_id == "learner_1"
    assert published_event.course_id == "course_py_1"
    assert published_event.item_id == "lab_1"
    assert published_event.passed is True


@pytest.mark.asyncio
async def test_list_question_banks_and_quiz_matrix_enforce_course_staff():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    mock_repo = AsyncMock()
    uc = QuizUseCase()
    learner = CurrentUserContext(id="learner_1", role="USER_ROLE_LEARNER")

    with (
        patch(
            "src.modules.assessment.application.quiz_usecase.async_session_scope",
            mock_scope,
        ),
        patch.object(uc, "_get_repo", new_callable=AsyncMock, return_value=mock_repo),
        patch.object(
            uc,
            "_verify_course_staff",
            new_callable=AsyncMock,
            side_effect=PermissionError("Forbidden"),
        ),
        pytest.raises(PermissionError),
    ):
        await uc.list_question_banks("course_1", current_user=learner)

    with (
        patch(
            "src.modules.assessment.application.quiz_usecase.async_session_scope",
            mock_scope,
        ),
        patch.object(uc, "_get_repo", new_callable=AsyncMock, return_value=mock_repo),
        patch.object(
            uc,
            "_verify_course_staff",
            new_callable=AsyncMock,
            side_effect=PermissionError("Forbidden"),
        ),
        pytest.raises(PermissionError),
    ):
        await uc.get_quiz_matrix("item_1", current_user=learner)


@pytest.mark.asyncio
async def test_catalog_get_course_detail_hides_draft_and_masks_test_cases_for_non_staff():
    lab_item = LearningItem(
        id="item_lab_1",
        title="Lab 1",
        type=ItemType.AUTO_GRADED_LAB,
        test_cases_json='[{"input":"1","expected_output":2,"is_hidden":false,"assertion_code":"assert f(1)==2"},{"input":"9","expected_output":10,"is_hidden":true,"assertion_code":"assert f(9)==10"}]',
    )
    lesson = Lesson(id="les_1", title="Lesson 1", items=[lab_item])
    week = WeekModule(id="wk_1", week_number=1, title="Week 1", lessons=[lesson])

    draft_course = Course(
        id="course_draft",
        title="Secret Draft",
        slug="secret-draft",
        owner_id="inst_1",
        status=CourseStatus.DRAFT,
        week_modules=[week],
    )
    pub_course = Course(
        id="course_pub",
        title="Public Course",
        slug="public-course",
        owner_id="inst_1",
        status=CourseStatus.PUBLISHED,
        week_modules=[week],
    )

    uc_mock = AsyncMock()
    uc_mock.get_course_recommendations.return_value = []
    uc_mock.get_specialization_for_course.return_value = None
    handler = CatalogHandler(uc_mock)

    # 1. Learner cannot view DRAFT course
    uc_mock.get_course_detail.return_value = draft_course
    with (
        patch(
            "src.modules.catalog.presentation.catalog_handler.get_current_user",
            return_value=CurrentUserContext(id="learner_1", role="USER_ROLE_LEARNER"),
        ),
        pytest.raises(ConnectError) as exc,
    ):
        await handler.get_course_detail(
            catalog_pb.GetCourseDetailRequest(id_or_slug="course_draft"), MagicMock()
        )
    assert exc.value.code == Code.NOT_FOUND

    # 2. Learner viewing PUBLISHED course gets masked test_cases_json
    uc_mock.get_course_detail.return_value = pub_course
    with patch(
        "src.modules.catalog.presentation.catalog_handler.get_current_user",
        return_value=CurrentUserContext(id="learner_1", role="USER_ROLE_LEARNER"),
    ):
        res_learner = await handler.get_course_detail(
            catalog_pb.GetCourseDetailRequest(id_or_slug="course_pub"), MagicMock()
        )
    assert res_learner.course is not None
    learner_tc_json = (
        res_learner.course.week_modules[0].lessons[0].items[0].test_cases_json
    )
    # Learner sees public sample test case (without assertion_code) and hidden placeholder only
    assert '"expected_output": 2' in learner_tc_json
    assert '"expected_output": 10' not in learner_tc_json
    assert "assertion_code" not in learner_tc_json
    assert '{"is_hidden": true}' in learner_tc_json

    # 3. Course Owner viewing PUBLISHED course still gets full test_cases_json
    with patch(
        "src.modules.catalog.presentation.catalog_handler.get_current_user",
        return_value=CurrentUserContext(id="inst_1", role="USER_ROLE_INSTRUCTOR"),
    ):
        res_owner = await handler.get_course_detail(
            catalog_pb.GetCourseDetailRequest(id_or_slug="course_pub"), MagicMock()
        )
    assert res_owner.course is not None
    assert (
        "assertion_code"
        in res_owner.course.week_modules[0].lessons[0].items[0].test_cases_json
    )


@pytest.mark.asyncio
async def test_certificate_blocks_audit_mode_and_revoked_certificate():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    from src.modules.certificate.infrastructure.repository import CertificateRepository

    mock_repo = AsyncMock(spec=CertificateRepository)
    mock_repo.get_course_details_by_id_or_slug.return_value = (
        "course_1",
        "Python 101",
        "Partner",
        "",
    )
    mock_repo.get_certificate.return_value = None

    uc = CertificateUseCase()
    with (
        patch(
            "src.modules.certificate.application.certificate_usecase.async_session_scope",
            mock_scope,
        ),
        patch.object(uc, "_get_repo", return_value=mock_repo),
        patch(
            "src.shared.access_policy.AccessPolicyService.verify_paid_access",
            new_callable=AsyncMock,
            return_value=(False, "Audit Mode bị chặn"),
        ),
    ):
        cert, err = await uc.get_verified_certificate("audit_user", "course_1")

    assert cert is None
    assert "Audit Mode" in err

    # Revoked certificate must not be returned as valid
    mock_repo.get_certificate.return_value = VerifiedCertificate(
        certificate_id="CERT-REVOKED1",
        user_id="u1",
        course_id="course_1",
        learner_name="U1",
        course_title="Python 101",
        partner_name="Partner",
        partner_logo_url="",
        issue_date="01/01/2026",
        verification_url="/verify/CERT-REVOKED1",
        qr_code_url="",
        open_badges_json_ld={},
        is_revoked=True,
        revoked_reason="Gian lận thi cử",
    )
    with (
        patch(
            "src.modules.certificate.application.certificate_usecase.async_session_scope",
            mock_scope,
        ),
        patch.object(uc, "_get_repo", return_value=mock_repo),
    ):
        cert_rev, err_rev = await uc.get_verified_certificate("u1", "course_1")

    assert cert_rev is None
    assert "đã bị thu hồi" in err_rev


@pytest.mark.asyncio
async def test_mark_item_complete_blocks_unpublished_course():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    draft_course = Course(
        id="course_draft",
        title="Draft",
        slug="draft",
        owner_id="inst_1",
        status=CourseStatus.DRAFT,
    )
    mock_catalog_repo = AsyncMock()
    mock_catalog_repo.get_course_detail.return_value = draft_course

    uc = LearningUseCase(
        repo_factory=lambda _s: AsyncMock(),
        catalog_repo_factory=lambda _s: mock_catalog_repo,
    )
    with (
        patch(
            "src.modules.learning.application.learning_usecase.async_session_scope",
            mock_scope,
        ),
        pytest.raises(PermissionError, match="chưa được xuất bản"),
    ):
        await uc.mark_item_complete("learner_1", "course_draft", "item_1")


@pytest.mark.asyncio
async def test_partner_ecdsa_key_pair_encryption_signing_and_direct_overwrite_blocked():
    pub_pem, enc_priv_pem = _generate_ec_key_pair()
    assert "BEGIN PUBLIC KEY" in pub_pem
    assert enc_priv_pem != ""
    assert "PRIVATE KEY" not in enc_priv_pem

    sig = sign_with_partner_private_key(enc_priv_pem, b'{"cert":"CERT-123"}')
    assert len(sig) > 20

    # Round-trip OpenBadges ES256 sign & verify must succeed and detect tampering
    from src.shared.crypto import (
        sign_open_badges_assertion,
        verify_open_badges_signature,
    )

    assertion = {
        "@context": "https://w3id.org/openbadges/v2",
        "type": "Assertion",
        "id": "https://lms.local/verify/CERT-TEST1",
        "verification": {"type": "hosted"},
    }
    signed_assertion = sign_open_badges_assertion(assertion, enc_priv_pem)
    assert signed_assertion["verification"]["type"] == "SignedBadge"
    assert verify_open_badges_signature(signed_assertion, [pub_pem]) is True

    tampered = dict(signed_assertion)
    tampered["id"] = "https://lms.local/verify/CERT-TAMPERED"
    assert verify_open_badges_signature(tampered, [pub_pem]) is False

    # Direct public_key_pem overwrite via update_partner must be blocked
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    existing = Partner(
        id="partner-1",
        name="Partner 1",
        slug="partner-1",
        public_key_pem=pub_pem,
        encrypted_private_key_pem=enc_priv_pem,
    )
    mock_repo = AsyncMock()
    mock_repo.get_by_id.return_value = existing
    admin = CurrentUserContext(id="admin_1", role="USER_ROLE_ADMIN")
    partner_uc = PartnerUseCase(repo=mock_repo)

    with (
        patch(
            "src.modules.partner.application.partner_usecase.async_session_scope",
            mock_scope,
        ),
        pytest.raises(ValueError, match="RotatePartnerKeyPair"),
    ):
        await partner_uc.update_partner(
            partner_id="partner-1",
            public_key_pem="-----BEGIN PUBLIC KEY-----\nFAKE\n-----END PUBLIC KEY-----",
            current_user=admin,
        )


def test_sanitize_sandbox_output_masks_paths_and_truncates(tmp_path):
    import os

    from src.modules.assessment.domain import MAX_SANDBOX_ERROR_DETAIL_CHARS
    from src.modules.assessment.infrastructure.sandbox_service import (
        _sanitize_sandbox_output,
    )

    sbx_dir = str(tmp_path / "lms_sbx_demo")
    real_dir = os.path.realpath(sbx_dir)
    escaped_dir = sbx_dir.replace("\\", "\\\\")

    raw = f'File "{sbx_dir}/user_code.py", real "{real_dir}", repr "{escaped_dir}"'
    sanitized = _sanitize_sandbox_output(raw, sbx_dir)
    assert sbx_dir not in sanitized
    assert real_dir not in sanitized
    assert escaped_dir not in sanitized
    assert "<sandbox>" in sanitized

    long_text = "E" * (MAX_SANDBOX_ERROR_DETAIL_CHARS + 500)
    truncated = _sanitize_sandbox_output(long_text, sbx_dir)
    assert truncated.endswith("... [truncated]")
    assert len(truncated) == MAX_SANDBOX_ERROR_DETAIL_CHARS + len("... [truncated]")


@pytest.mark.asyncio
async def test_sandbox_does_not_fall_back_to_local_run_when_runner_is_down(tmp_path):
    executor = PythonCodeSandboxExecutor(socket_path=str(tmp_path / "missing.sock"))

    res = await executor.execute_python("x = 1", [{"assertion_code": "assert x == 1"}])

    assert res.passed is False
    assert "Internal sandbox error" in res.test_logs


@pytest.mark.asyncio
async def test_sandbox_sends_submission_to_isolated_runner(tmp_path):
    if sys.platform == "win32":
        pytest.skip("Unix sockets are Linux-only")

    import json

    received = {}

    async def fake_runner(reader, writer):
        received.update(json.loads(await reader.read(-1)))
        writer.write(b'{"stdout": "", "stderr": "", "timed_out": true}')
        await writer.drain()
        writer.close()

    path = str(tmp_path / "runner.sock")
    server = await asyncio.start_unix_server(fake_runner, path=path)
    async with server:
        res = await PythonCodeSandboxExecutor(socket_path=path).execute_python(
            "x = 1", [{"assertion_code": "assert x == 1"}]
        )

    assert received["user_code.py"] == "x = 1"
    assert received["memory_limit_mb"] == 256
    assert "[TIMEOUT]" in res.test_logs
