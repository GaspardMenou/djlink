use djlink_status::{
    decode_fixed_stream, loop_position_raw_to_ms, CdjStatus, LoopBounds, PlayState1, PlayState3,
    TrackSourceSlot, TrackType, BEAT_NUMBER_UNKNOWN_RAW, BPM_UNKNOWN_RAW, EXTENDED_LOOP_MIN_LEN,
    FLAG_MASTER, FLAG_ON_AIR, FLAG_PLAYING, FLAG_SYNCED, MASTER_HANDOFF_NONE,
    PACKET_TYPE_CDJ_STATUS, PROLINK_MAGIC, STANDARD_STATUS_PACKET_LEN,
};

fn synthetic_status(len: usize) -> Vec<u8> {
    let mut bytes = vec![0u8; len];
    bytes[0..10].copy_from_slice(PROLINK_MAGIC);
    bytes[0x0a] = PACKET_TYPE_CDJ_STATUS;
    bytes[0x0b..0x13].copy_from_slice(b"CDJ-3000");
    bytes[0x21] = 2;
    let payload_len = (len - 0x24) as u16;
    bytes[0x22..0x24].copy_from_slice(&payload_len.to_be_bytes());
    bytes[0x28] = 1;
    bytes[0x29] = 3; // USB
    bytes[0x2a] = 1; // REKORDBOX
    bytes[0x2c..0x30].copy_from_slice(&512u32.to_be_bytes());
    bytes[0x7b] = 4; // LOOPING
    bytes[0x89] = FLAG_PLAYING | FLAG_ON_AIR | FLAG_SYNCED | FLAG_MASTER;
    bytes[0x8d..0x90].copy_from_slice(&[0x10, 0x00, 0x00]);
    bytes[0x92..0x94].copy_from_slice(&20_000u16.to_be_bytes());
    bytes[0x9d] = 0x0b; // SLIPPING
    bytes[0x9f] = MASTER_HANDOFF_NONE;
    bytes[0xa0..0xa4].copy_from_slice(&64u32.to_be_bytes());
    bytes[0xa6] = 1;
    bytes[0xc8..0xcc].copy_from_slice(&900u32.to_be_bytes());
    bytes
}

#[test]
fn extended_512_loop_in_out_and_regression_check_values() {
    // Matches RegressionCheck.loopReports(): 512-byte packet, IN = 0, raw OUT = 31 -> 2031 ms, 4 beats.
    let mut packet = synthetic_status(512);
    packet[0x29] = 14; // BEATPORT_LINK_STREAMING_AZ
    packet[0x2a] = 6; // STREAMING
    packet[0x1b6..0x1ba].copy_from_slice(&0u32.to_be_bytes());
    packet[0x1be..0x1c2].copy_from_slice(&31u32.to_be_bytes());
    packet[0x1c8..0x1ca].copy_from_slice(&4u16.to_be_bytes());

    let status = CdjStatus::parse(&packet).expect("valid 512-byte loop status");
    assert_eq!(status.slot(), TrackSourceSlot::BeatportLinkStreamingAz);
    assert_eq!(status.track_type(), TrackType::Streaming);
    assert_eq!(status.play_state(), PlayState1::Looping);
    assert_eq!(status.play_state_3(), PlayState3::Slipping);
    assert!(status.can_report_looping());
    assert_eq!(
        status.active_loop(),
        Some(LoopBounds {
            start_ms: 0,
            end_ms: 2_031,
            beats: Some(4),
        })
    );
    assert_eq!(
        status.format_status_line(),
        "2 512 1 14 6 4 true true true 20000 1 64 900"
    );
}

#[test]
fn extended_loop_non_zero_in_and_out_conversion_without_overflow() {
    assert_eq!(loop_position_raw_to_ms(0), 0);
    assert_eq!(loop_position_raw_to_ms(31), 2_031);
    assert_eq!(loop_position_raw_to_ms(1_000), 65_536);
    assert_eq!(loop_position_raw_to_ms(u32::MAX), 281_474_976_645);

    let mut packet = synthetic_status(EXTENDED_LOOP_MIN_LEN);
    packet[0x1b6..0x1ba].copy_from_slice(&1_525u32.to_be_bytes());
    packet[0x1be..0x1c2].copy_from_slice(&1_549u32.to_be_bytes());
    packet[0x1c8..0x1ca].copy_from_slice(&8u16.to_be_bytes());

    let status = CdjStatus::parse(&packet).expect("valid 458-byte loop status");
    assert_eq!(
        status.active_loop(),
        Some(LoopBounds {
            start_ms: 99_942,
            end_ms: 101_515,
            beats: Some(8),
        })
    );
}

#[test]
fn standard_292_loop_status_reports_looping_without_in_out_bounds() {
    let packet = synthetic_status(STANDARD_STATUS_PACKET_LEN);
    let status = CdjStatus::parse(&packet).expect("valid 292-byte loop status");

    assert!(status.is_looping());
    assert!(!status.can_report_looping());
    assert_eq!(status.raw_loop_bounds(), None);
    assert_eq!(status.active_loop(), None);
}

#[test]
fn stream_roundtrip_matches_compare_py_13_fields() {
    let mut p1 = synthetic_status(STANDARD_STATUS_PACKET_LEN);
    p1[0x21] = 1;
    p1[0x29] = 7;
    p1[0x7b] = 3;
    p1[0x89] = FLAG_PLAYING | FLAG_MASTER;
    p1[0x92..0x94].copy_from_slice(&12_800u16.to_be_bytes());
    p1[0xa0..0xa4].copy_from_slice(&161u32.to_be_bytes());
    p1[0xa6] = 1;
    p1[0xc8..0xcc].copy_from_slice(&100u32.to_be_bytes());

    let mut p2 = synthetic_status(STANDARD_STATUS_PACKET_LEN);
    p2[0x21] = 3;
    p2[0x28] = 0;
    p2[0x29] = 0;
    p2[0x2a] = 0;
    p2[0x2c..0x30].copy_from_slice(&0u32.to_be_bytes());
    p2[0x7b] = 0;
    p2[0x89] = 0x80;
    p2[0x92..0x94].copy_from_slice(&BPM_UNKNOWN_RAW.to_be_bytes());
    p2[0xa0..0xa4].copy_from_slice(&BEAT_NUMBER_UNKNOWN_RAW.to_be_bytes());
    p2[0xa6] = 0;
    p2[0xc8..0xcc].copy_from_slice(&101u32.to_be_bytes());

    let mut input = Vec::with_capacity(STANDARD_STATUS_PACKET_LEN * 2);
    input.extend_from_slice(&p1);
    input.extend_from_slice(&p2);

    let mut out = Vec::new();
    let count = decode_fixed_stream(&input[..], &mut out, STANDARD_STATUS_PACKET_LEN)
        .expect("stream decode");
    assert_eq!(count, 2);

    let lines: Vec<&str> = std::str::from_utf8(&out).unwrap().lines().collect();
    assert_eq!(
        lines,
        vec![
            "1 512 1 7 1 3 false false true 12800 1 161 100",
            "3 0 0 0 0 0 false false false null 0 null 101",
        ]
    );
}
