"""Unit tests for pure domain video subtitle utilities and WebVTT/SRT conversion."""

import itertools

import pytest

from src.modules.catalog.domain.subtitle_generator import (
    TranscriptSegment,
    convert_srt_to_webvtt,
    extract_youtube_video_id,
    format_vtt_timestamp,
    get_subtitle_language_label,
    is_supported_subtitle_language,
    normalize_segments,
    normalize_subtitle_language,
    parse_vtt_timestamp,
    parse_webvtt,
    segments_to_webvtt,
    wrap_subtitle_text,
)


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://youtube.com/watch?list=PL123&v=abc_123-XYZ&t=42s", "abc_123-XYZ"),
        ("https://youtu.be/dQw4w9WgXcQ?t=10", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/embed/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://minio.local:9000/bucket/videos/demo.mp4", None),
        ("https://youtube.com/watch?v=short", None),
        ("", None),
    ],
)
def test_extract_youtube_video_id(url: str, expected: str | None) -> None:
    assert extract_youtube_video_id(url) == expected


def test_language_helpers() -> None:
    assert normalize_subtitle_language("vi-VN") == "vi"
    assert normalize_subtitle_language("  EN_US ") == "en"
    assert normalize_subtitle_language("") == ""
    assert is_supported_subtitle_language("vi") is True
    assert is_supported_subtitle_language("ja-JP") is True
    assert is_supported_subtitle_language("xx") is False
    assert get_subtitle_language_label("vi") == "Tiếng Việt"
    assert get_subtitle_language_label("en") == "English"
    assert get_subtitle_language_label("ja") == "日本語"
    assert get_subtitle_language_label("pt") == "PT"
    assert get_subtitle_language_label("") == "Tiếng Việt"


def test_timestamp_roundtrip_and_invalid() -> None:
    assert format_vtt_timestamp(0.0) == "00:00:00.000"
    assert format_vtt_timestamp(-5.0) == "00:00:00.000"
    assert format_vtt_timestamp(3661.25) == "01:01:01.250"

    assert parse_vtt_timestamp("01:01:01.250") == pytest.approx(3661.25)
    assert parse_vtt_timestamp("02:15,500") == pytest.approx(135.5)

    with pytest.raises(ValueError, match="mốc thời gian"):
        parse_vtt_timestamp("not-a-timestamp")


def test_wrap_subtitle_text_respects_line_and_block_limits() -> None:
    text = (
        "Hôm nay chúng ta sẽ tìm hiểu cách triển khai Docker container "
        "với PostgreSQL và ConnectRPC trong hệ thống thực tế."
    )
    blocks = wrap_subtitle_text(text, max_chars_per_line=42, max_lines=2)
    assert len(blocks) >= 2
    for block in blocks:
        lines = block.split("\n")
        assert len(lines) <= 2
        for line in lines:
            assert len(line) <= 42

    assert wrap_subtitle_text("<b>   </b>") == []


def test_segments_to_webvtt_and_parse_roundtrip() -> None:
    raw_segments = [
        TranscriptSegment(0.0, 3.2, "Xin chào các bạn đến với bài học Docker."),
        TranscriptSegment(3.0, 6.5, "<i>Hôm nay</i> chúng ta học về Dockerfile."),
        TranscriptSegment(6.5, 7.0, "   "),  # empty should be skipped
    ]
    vtt = segments_to_webvtt(raw_segments)
    assert vtt.startswith("WEBVTT\n\n")
    assert "00:00:00.000 --> 00:00:03.200" in vtt
    # Monotonic: second cue starts at >= 3.200 (previous end)
    assert "00:00:03.200 --> 00:00:06.500" in vtt
    assert "<i>" not in vtt

    parsed = parse_webvtt(vtt)
    assert len(parsed) == 2
    assert parsed[0].start_seconds == pytest.approx(0.0)
    assert parsed[0].text == "Xin chào các bạn đến với bài học Docker."
    assert parsed[1].start_seconds == pytest.approx(3.2)


def test_normalize_segments_splits_long_text_proportionally() -> None:
    long_text = (
        "Đây là một đoạn giảng rất dài để kiểm tra thuật toán chia khối phụ đề "
        "tự động thành nhiều cue nhỏ hơn với mốc thời gian tăng dần đều."
    )
    normalized = normalize_segments([TranscriptSegment(10.0, 22.0, long_text)])
    assert len(normalized) >= 2
    assert normalized[0].start_seconds == pytest.approx(10.0)
    assert normalized[-1].end_seconds == pytest.approx(22.0)
    for prev, curr in itertools.pairwise(normalized):
        assert curr.start_seconds >= prev.end_seconds


def test_convert_srt_to_webvtt() -> None:
    srt = (
        "\ufeff1\r\n"
        "00:00:01,000 --> 00:00:04,250\r\n"
        "Xin chào học viên!\r\n"
        "\r\n"
        "2\r\n"
        "00:00:05,500 --> 00:00:09,000\r\n"
        "Bắt đầu bài học thôi.\r\n"
    )
    vtt = convert_srt_to_webvtt(srt)
    assert vtt.startswith("WEBVTT\n\n")
    assert "00:00:01.000 --> 00:00:04.250" in vtt
    assert "00:00:05.500 --> 00:00:09.000" in vtt
    assert "Xin chào học viên!" in vtt

    with pytest.raises(ValueError, match="không chứa câu thoại hợp lệ"):
        convert_srt_to_webvtt("invalid content without timestamps")
