use std::error::Error;
use std::fmt;
use std::io::{self, Write};

/// 10-byte PRO DJ LINK UDP packet magic header (`"Qspt1WmJOL"`).
pub const PROLINK_MAGIC: &[u8; 10] = b"Qspt1WmJOL";

/// Standard CDJ status packet type byte at offset `0x0a`.
pub const PACKET_TYPE_CDJ_STATUS: u8 = 0x0a;

/// Rekordbox Lighting / XDJ-AZ lighting status packet type byte at offset `0x0a`.
pub const PACKET_TYPE_LIGHTING_STATUS: u8 = 0x10;

/// Minimum supported status packet length (`0xcc`, 204 bytes), matching Beat Link `CdjStatus`.
pub const MIN_STATUS_PACKET_LEN: usize = 0xcc;

/// Minimum packet length where the status flags byte (`0x89`) reports the playing bit directly.
pub const NEXUS_FLAGS_MIN_LEN: usize = 0xd4;

/// Fixed packet size of standard XDJ-AZ / CDJ-2000NXS2 status packets (`0x124`, 292 bytes).
pub const STANDARD_STATUS_PACKET_LEN: usize = 292;

/// Minimum packet length capable of reporting extended active loop bounds (`0x1ca`, 458 bytes).
pub const EXTENDED_LOOP_MIN_LEN: usize = 0x1ca;

/// Status flag bit at offset `0x89`: degraded BPM-only sync.
pub const FLAG_BPM_SYNC: u8 = 0x02;
/// Status flag bit at offset `0x89`: player is on air.
pub const FLAG_ON_AIR: u8 = 0x08;
/// Status flag bit at offset `0x89`: player is synced.
pub const FLAG_SYNCED: u8 = 0x10;
/// Status flag bit at offset `0x89`: player is tempo master.
pub const FLAG_MASTER: u8 = 0x20;
/// Status flag bit at offset `0x89`: player is playing.
pub const FLAG_PLAYING: u8 = 0x40;

/// Nominal pitch value representing 0.0% tempo adjustment (`0x100000`).
pub const NOMINAL_PITCH: u32 = 0x0010_0000;

/// Raw sentinel value at `0x92..0x94` indicating an unknown/absent BPM.
pub const BPM_UNKNOWN_RAW: u16 = 0xffff;

/// Raw sentinel value at `0xa0..0xa4` indicating an unknown/absent beat number.
pub const BEAT_NUMBER_UNKNOWN_RAW: u32 = 0xffff_ffff;

/// Raw sentinel value at `0x9f` indicating no master handoff in progress.
pub const MASTER_HANDOFF_NONE: u8 = 0xff;

/// Packet kind at offset `0x0a`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StatusPacketKind {
    /// Standard CDJ status packet (`0x0a`).
    CdjStatus,
    /// Rekordbox Lighting / XDJ-AZ lighting status packet (`0x10`).
    LightingStatus,
}

impl StatusPacketKind {
    pub fn from_raw(raw: u8) -> Option<Self> {
        match raw {
            PACKET_TYPE_CDJ_STATUS => Some(Self::CdjStatus),
            PACKET_TYPE_LIGHTING_STATUS => Some(Self::LightingStatus),
            _ => None,
        }
    }

    pub fn raw(self) -> u8 {
        match self {
            Self::CdjStatus => PACKET_TYPE_CDJ_STATUS,
            Self::LightingStatus => PACKET_TYPE_LIGHTING_STATUS,
        }
    }
}

/// Media slot from which the loaded track originates (`0x29`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrackSourceSlot {
    NoTrack,
    Cd,
    Sd,
    Usb,
    Collection,
    /// Secondary USB slot reported by XDJ-AZ (`7`).
    Usb2,
    /// Beatport LINK streaming slot (`9`).
    BeatportLinkStreaming,
    /// Beatport LINK streaming slot reported by XDJ-AZ (`14`).
    BeatportLinkStreamingAz,
    Unknown(u8),
}

impl TrackSourceSlot {
    pub fn from_raw(raw: u8) -> Self {
        match raw {
            0 => Self::NoTrack,
            1 => Self::Cd,
            2 => Self::Sd,
            3 => Self::Usb,
            4 => Self::Collection,
            7 => Self::Usb2,
            9 => Self::BeatportLinkStreaming,
            14 => Self::BeatportLinkStreamingAz,
            other => Self::Unknown(other),
        }
    }

    pub fn raw(self) -> u8 {
        match self {
            Self::NoTrack => 0,
            Self::Cd => 1,
            Self::Sd => 2,
            Self::Usb => 3,
            Self::Collection => 4,
            Self::Usb2 => 7,
            Self::BeatportLinkStreaming => 9,
            Self::BeatportLinkStreamingAz => 14,
            Self::Unknown(other) => other,
        }
    }
}

/// Type of the loaded track (`0x2a`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrackType {
    NoTrack,
    Rekordbox,
    Unanalyzed,
    CdDigitalAudio,
    /// Streaming track reported by modern players including XDJ-AZ (`6`).
    Streaming,
    Unknown(u8),
}

impl TrackType {
    pub fn from_raw(raw: u8) -> Self {
        match raw {
            0 => Self::NoTrack,
            1 => Self::Rekordbox,
            2 => Self::Unanalyzed,
            5 => Self::CdDigitalAudio,
            6 => Self::Streaming,
            other => Self::Unknown(other),
        }
    }

    pub fn raw(self) -> u8 {
        match self {
            Self::NoTrack => 0,
            Self::Rekordbox => 1,
            Self::Unanalyzed => 2,
            Self::CdDigitalAudio => 5,
            Self::Streaming => 6,
            Self::Unknown(other) => other,
        }
    }
}

/// Primary play state reported at offset `0x7b`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlayState1 {
    NoTrack,
    Loading,
    Playing,
    Looping,
    Paused,
    Cued,
    CuePlaying,
    CueScratching,
    Searching,
    Ended,
    /// Emergency loop state (`0x12`).
    EmergencyLoop,
    Unknown(u8),
}

impl PlayState1 {
    pub fn from_raw(raw: u8) -> Self {
        match raw {
            0 => Self::NoTrack,
            2 => Self::Loading,
            3 => Self::Playing,
            4 => Self::Looping,
            5 => Self::Paused,
            6 => Self::Cued,
            7 => Self::CuePlaying,
            8 => Self::CueScratching,
            9 => Self::Searching,
            17 => Self::Ended,
            0x12 => Self::EmergencyLoop,
            other => Self::Unknown(other),
        }
    }

    pub fn raw(self) -> u8 {
        match self {
            Self::NoTrack => 0,
            Self::Loading => 2,
            Self::Playing => 3,
            Self::Looping => 4,
            Self::Paused => 5,
            Self::Cued => 6,
            Self::CuePlaying => 7,
            Self::CueScratching => 8,
            Self::Searching => 9,
            Self::Ended => 17,
            Self::EmergencyLoop => 0x12,
            Self::Unknown(other) => other,
        }
    }
}

/// Secondary play state reported at offset `0x8b`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlayState2 {
    Moving,
    Stopped,
    Unknown(u8),
}

impl PlayState2 {
    pub fn from_raw(raw: u8) -> Self {
        match raw {
            0x6a | 0x7a | 0xfa => Self::Moving,
            0x6e | 0x7e | 0xfe => Self::Stopped,
            other => Self::Unknown(other),
        }
    }
}

/// Tertiary play state reported at offset `0x9d`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlayState3 {
    NoTrack,
    PausedOrReverse,
    ForwardVinyl,
    /// Slip mode active (`0x0b`).
    Slipping,
    ForwardCdj,
    Unknown(u8),
}

impl PlayState3 {
    pub fn from_raw(raw: u8) -> Self {
        match raw {
            0 => Self::NoTrack,
            1 => Self::PausedOrReverse,
            9 => Self::ForwardVinyl,
            0x0b => Self::Slipping,
            13 => Self::ForwardCdj,
            other => Self::Unknown(other),
        }
    }

    pub fn raw(self) -> u8 {
        match self {
            Self::NoTrack => 0,
            Self::PausedOrReverse => 1,
            Self::ForwardVinyl => 9,
            Self::Slipping => 0x0b,
            Self::ForwardCdj => 13,
            Self::Unknown(other) => other,
        }
    }
}

/// Extended loop IN/OUT bounds decoded from status packets of at least 458 bytes (`0x1ca`).
///
/// Offsets and unit conversion follow Beat Link `CdjStatus`, `anweiss/prodjlink-rs`, and the
/// Wireshark Lua dissector:
/// - `0x1b6..0x1ba`: loop start raw `u32`, converted via `raw * 65_536 / 1_000` (ms)
/// - `0x1be..0x1c2`: loop end raw `u32`, converted via `raw * 65_536 / 1_000` (ms)
/// - `0x1c8..0x1ca`: active loop length in beats (`u16`, `0` means absent/unspecified)
///
/// Note: alternative offset hypotheses (such as `0x1bc`/`0x1c4` directly in milliseconds in
/// `takeoff-pdm/prolink-rs`) are not silently mixed here; see `docs/comparatif-protocoles.md`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LoopBounds {
    pub start_ms: u64,
    pub end_ms: u64,
    pub beats: Option<u16>,
}

impl LoopBounds {
    /// Returns `true` if `end_ms > start_ms` (valid non-empty loop window, including `start_ms == 0`).
    pub fn is_valid_window(&self) -> bool {
        self.end_ms > self.start_ms
    }

    /// Loop duration in milliseconds when `end_ms > start_ms`.
    pub fn duration_ms(&self) -> Option<u64> {
        self.end_ms.checked_sub(self.start_ms).filter(|&d| d > 0)
    }
}

/// Converts a raw 32-bit extended loop position (`0x1b6` or `0x1be`) into milliseconds.
pub fn loop_position_raw_to_ms(raw: u32) -> u64 {
    u64::from(raw) * 65_536 / 1_000
}

/// Error returned when decoding a raw PRO DJ LINK status packet fails.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ParseError {
    /// Packet is shorter than [`MIN_STATUS_PACKET_LEN`] (204 bytes).
    TooShort { actual: usize, minimum: usize },
    /// Packet does not begin with [`PROLINK_MAGIC`] (`"Qspt1WmJOL"`).
    InvalidMagic,
    /// Packet type byte at `0x0a` is neither `0x0a` (CDJ status) nor `0x10` (Lighting status).
    UnsupportedPacketType(u8),
}

impl fmt::Display for ParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match *self {
            Self::TooShort { actual, minimum } => {
                write!(
                    f,
                    "status packet too short: got {} bytes, need at least {}",
                    actual, minimum
                )
            }
            Self::InvalidMagic => write!(f, "invalid PRO DJ LINK header magic"),
            Self::UnsupportedPacketType(kind) => {
                write!(f, "unsupported PRO DJ LINK status packet type 0x{:02x}", kind)
            }
        }
    }
}

impl Error for ParseError {}

/// Decoded PRO DJ LINK CDJ status packet (stateless, offline, read-only).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CdjStatus {
    pub packet_kind: StatusPacketKind,
    pub packet_len: usize,
    pub reported_payload_len: u16,
    pub device_name: String,
    pub firmware_version: String,
    pub deck: u8,
    pub busy: bool,
    pub track_id: u32,
    pub track_number: u16,
    pub source_player: u8,
    pub slot_raw: u8,
    pub track_type_raw: u8,
    pub play_state_raw: u8,
    pub play_state_2_raw: u8,
    pub play_state_3_raw: u8,
    pub status_flags: u8,
    pub on_air: bool,
    pub sync: bool,
    pub master: bool,
    pub bpm_only_sync: bool,
    pub pitch: u32,
    pub bpm100: Option<u16>,
    pub sync_number: u32,
    pub master_handoff_to: Option<u8>,
    pub beat_in_bar: u8,
    pub beat_number: Option<u32>,
    pub cue_countdown: u16,
    pub packet_number: u32,
    raw_loop_bounds: Option<LoopBounds>,
}

impl CdjStatus {
    /// Parses a single PRO DJ LINK status UDP payload (minimum 204 bytes; standard 292 bytes;
    /// extended loop payloads >= 458 bytes).
    pub fn parse(bytes: &[u8]) -> Result<Self, ParseError> {
        if bytes.len() < MIN_STATUS_PACKET_LEN {
            return Err(ParseError::TooShort {
                actual: bytes.len(),
                minimum: MIN_STATUS_PACKET_LEN,
            });
        }
        if &bytes[0..10] != PROLINK_MAGIC {
            return Err(ParseError::InvalidMagic);
        }
        let packet_kind = StatusPacketKind::from_raw(bytes[0x0a])
            .ok_or(ParseError::UnsupportedPacketType(bytes[0x0a]))?;

        let device_name = decode_c_ascii(&bytes[0x0b..0x1f]);
        let deck = bytes[0x21];
        let reported_payload_len = read_be_u16(bytes, 0x22);
        let busy = bytes[0x27] != 0;
        let source_player = bytes[0x28];
        let slot_raw = bytes[0x29];
        let track_type_raw = bytes[0x2a];
        let track_id = read_be_u32(bytes, 0x2c);
        let track_number = read_be_u16(bytes, 0x32);
        let play_state_raw = bytes[0x7b];
        let firmware_version = decode_c_ascii(&bytes[0x7c..0x80]);
        let sync_number = read_be_u32(bytes, 0x84);
        let status_flags = bytes[0x89];
        let play_state_2_raw = bytes[0x8b];
        let pitch = read_be_u24(bytes, 0x8d);

        let raw_bpm = read_be_u16(bytes, 0x92);
        let bpm100 = if raw_bpm == BPM_UNKNOWN_RAW {
            None
        } else {
            Some(raw_bpm)
        };

        let play_state_3_raw = bytes[0x9d];
        let handoff = bytes[0x9f];
        let master_handoff_to = if handoff == MASTER_HANDOFF_NONE {
            None
        } else {
            Some(handoff)
        };

        let raw_beat = read_be_u32(bytes, 0xa0);
        let beat_number = if raw_beat == BEAT_NUMBER_UNKNOWN_RAW {
            None
        } else {
            Some(raw_beat)
        };

        let cue_countdown = read_be_u16(bytes, 0xa4);
        let beat_in_bar = bytes[0xa6];
        let packet_number = read_be_u32(bytes, 0xc8);

        let raw_loop_bounds = if bytes.len() >= EXTENDED_LOOP_MIN_LEN {
            let start_raw = read_be_u32(bytes, 0x1b6);
            let end_raw = read_be_u32(bytes, 0x1be);
            let beats_raw = read_be_u16(bytes, 0x1c8);
            Some(LoopBounds {
                start_ms: loop_position_raw_to_ms(start_raw),
                end_ms: loop_position_raw_to_ms(end_raw),
                beats: if beats_raw > 0 { Some(beats_raw) } else { None },
            })
        } else {
            None
        };

        Ok(Self {
            packet_kind,
            packet_len: bytes.len(),
            reported_payload_len,
            device_name,
            firmware_version,
            deck,
            busy,
            track_id,
            track_number,
            source_player,
            slot_raw,
            track_type_raw,
            play_state_raw,
            play_state_2_raw,
            play_state_3_raw,
            status_flags,
            on_air: (status_flags & FLAG_ON_AIR) != 0,
            sync: (status_flags & FLAG_SYNCED) != 0,
            master: (status_flags & FLAG_MASTER) != 0,
            bpm_only_sync: (status_flags & FLAG_BPM_SYNC) != 0,
            pitch,
            bpm100,
            sync_number,
            master_handoff_to,
            beat_in_bar,
            beat_number,
            cue_countdown,
            packet_number,
            raw_loop_bounds,
        })
    }

    pub fn slot(&self) -> TrackSourceSlot {
        TrackSourceSlot::from_raw(self.slot_raw)
    }

    pub fn track_type(&self) -> TrackType {
        TrackType::from_raw(self.track_type_raw)
    }

    pub fn play_state(&self) -> PlayState1 {
        PlayState1::from_raw(self.play_state_raw)
    }

    pub fn play_state_2(&self) -> PlayState2 {
        PlayState2::from_raw(self.play_state_2_raw)
    }

    pub fn play_state_3(&self) -> PlayState3 {
        PlayState3::from_raw(self.play_state_3_raw)
    }

    /// Mirrors Beat Link `CdjStatus.isPlaying()`, including pre-nexus packets shorter than `0xd4`.
    pub fn is_playing(&self) -> bool {
        if self.packet_len >= NEXUS_FLAGS_MIN_LEN {
            (self.status_flags & FLAG_PLAYING) != 0
        } else {
            matches!(self.play_state(), PlayState1::Playing | PlayState1::Looping)
                || (self.play_state() == PlayState1::Searching
                    && self.play_state_2() == PlayState2::Moving)
        }
    }

    /// Returns `true` when `play_state == PlayState1::Looping` (`0x04`).
    ///
    /// Emergency loop (`0x12`) is distinguished via [`Self::is_emergency_loop`].
    pub fn is_looping(&self) -> bool {
        self.play_state() == PlayState1::Looping
    }

    /// Returns `true` when `play_state == PlayState1::EmergencyLoop` (`0x12`).
    pub fn is_emergency_loop(&self) -> bool {
        self.play_state() == PlayState1::EmergencyLoop
    }

    /// Returns `true` when `play_state_3 == PlayState3::Slipping` (`0x0b`).
    pub fn is_slipping(&self) -> bool {
        self.play_state_3() == PlayState3::Slipping
    }

    /// Returns `true` if the packet length is at least `0x1ca` (458 bytes) and can carry
    /// extended loop IN/OUT bounds.
    pub fn can_report_looping(&self) -> bool {
        self.raw_loop_bounds.is_some()
    }

    /// Raw extended loop fields decoded from `0x1b6`/`0x1be`/`0x1c8` when `packet_len >= 458`,
    /// without filtering on active loop state or `end_ms > start_ms`.
    pub fn raw_loop_bounds(&self) -> Option<LoopBounds> {
        self.raw_loop_bounds
    }

    /// Active validated loop IN/OUT bounds, matching Beat Link / DJ Link rules:
    /// - `play_state` must be `Looping` (`0x04`, excluding `EmergencyLoop` `0x12` and non-looping states)
    /// - packet length must be at least 458 bytes (`0x1ca`)
    /// - `end_ms > start_ms` (permits `start_ms == 0` and missing beat counts)
    pub fn active_loop(&self) -> Option<LoopBounds> {
        if !self.is_looping() {
            return None;
        }
        self.raw_loop_bounds.filter(LoopBounds::is_valid_window)
    }

    /// Pitch multiplier relative to nominal tempo (`1.0` at `0x100000`).
    pub fn pitch_multiplier(&self) -> f64 {
        f64::from(self.pitch) / f64::from(NOMINAL_PITCH)
    }

    /// Effective tempo in BPM combining nominal track BPM and playback pitch.
    pub fn effective_bpm(&self) -> Option<f64> {
        self.bpm100
            .map(|bpm| (f64::from(bpm) / 100.0) * self.pitch_multiplier())
    }

    /// Formats the 13 space-separated fields expected by `scripts/protocol/compare.py`
    /// and matching `scripts/protocol/StatusReader.java`'s field ordering:
    /// `deck trackId sourcePlayer slot trackType playState onAir sync master bpm100 beatInBar beatNumber packet`.
    ///
    /// Absent BPM (`0xffff`) and absent beat number (`0xffffffff`) are formatted as `null`.
    pub fn format_status_line(&self) -> String {
        let mut out = String::with_capacity(64);
        let _ = self.write_status_line_fmt(&mut out);
        out
    }

    /// Writes the 13-field status line followed by `\n` to `writer`.
    pub fn write_status_line<W: Write>(&self, writer: &mut W) -> io::Result<()> {
        write!(
            writer,
            "{} {} {} {} {} {} {} {} {} ",
            self.deck,
            self.track_id,
            self.source_player,
            self.slot_raw,
            self.track_type_raw,
            self.play_state_raw,
            self.on_air,
            self.sync,
            self.master
        )?;
        match self.bpm100 {
            Some(bpm) => write!(writer, "{} ", bpm)?,
            None => write!(writer, "null ")?,
        }
        write!(writer, "{} ", self.beat_in_bar)?;
        match self.beat_number {
            Some(beat) => write!(writer, "{} ", beat)?,
            None => write!(writer, "null ")?,
        }
        writeln!(writer, "{}", self.packet_number)
    }

    fn write_status_line_fmt(&self, out: &mut String) -> fmt::Result {
        use fmt::Write as _;
        write!(
            out,
            "{} {} {} {} {} {} {} {} {} ",
            self.deck,
            self.track_id,
            self.source_player,
            self.slot_raw,
            self.track_type_raw,
            self.play_state_raw,
            self.on_air,
            self.sync,
            self.master
        )?;
        match self.bpm100 {
            Some(bpm) => write!(out, "{} ", bpm)?,
            None => write!(out, "null ")?,
        }
        write!(out, "{} ", self.beat_in_bar)?;
        match self.beat_number {
            Some(beat) => write!(out, "{} ", beat)?,
            None => write!(out, "null ")?,
        }
        write!(out, "{}", self.packet_number)
    }
}

fn read_be_u16(bytes: &[u8], offset: usize) -> u16 {
    u16::from_be_bytes([bytes[offset], bytes[offset + 1]])
}

fn read_be_u24(bytes: &[u8], offset: usize) -> u32 {
    u32::from_be_bytes([0, bytes[offset], bytes[offset + 1], bytes[offset + 2]])
}

fn read_be_u32(bytes: &[u8], offset: usize) -> u32 {
    u32::from_be_bytes([
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
    ])
}

fn decode_c_ascii(slice: &[u8]) -> String {
    let end = slice.iter().position(|&b| b == 0).unwrap_or(slice.len());
    String::from_utf8_lossy(&slice[..end]).trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_packet(len: usize) -> Vec<u8> {
        let mut p = vec![0u8; len];
        p[0..10].copy_from_slice(PROLINK_MAGIC);
        p[0x0a] = PACKET_TYPE_CDJ_STATUS;
        p[0x0b..0x11].copy_from_slice(b"XDJ-AZ");
        p[0x21] = 1; // deck
        let payload_len = (len.saturating_sub(0x24)) as u16;
        p[0x22..0x24].copy_from_slice(&payload_len.to_be_bytes());
        p[0x27] = 1; // busy
        p[0x28] = 1; // sourcePlayer
        p[0x29] = 7; // USB_2_SLOT
        p[0x2a] = 1; // REKORDBOX
        p[0x2c..0x30].copy_from_slice(&88u32.to_be_bytes());
        p[0x32..0x34].copy_from_slice(&3u16.to_be_bytes());
        p[0x7b] = 3; // PLAYING
        p[0x7c..0x80].copy_from_slice(b"1.12");
        p[0x89] = FLAG_PLAYING | FLAG_MASTER | FLAG_SYNCED | FLAG_ON_AIR;
        p[0x8b] = 0x7a; // MOVING
        p[0x8d..0x90].copy_from_slice(&[0x10, 0x00, 0x00]); // nominal pitch
        p[0x92..0x94].copy_from_slice(&12_800u16.to_be_bytes()); // 128.00 BPM
        p[0x9d] = 9; // FORWARD_VINYL
        p[0x9f] = MASTER_HANDOFF_NONE;
        p[0xa0..0xa4].copy_from_slice(&33u32.to_be_bytes()); // beatNumber
        p[0xa4..0xa6].copy_from_slice(&511u16.to_be_bytes()); // cueCountdown
        p[0xa6] = 2; // beatInBar
        p[0xc8..0xcc].copy_from_slice(&120u32.to_be_bytes()); // packetNumber
        p
    }

    #[test]
    fn parse_standard_292_az_status_and_13_field_line() {
        let packet = build_packet(STANDARD_STATUS_PACKET_LEN);
        let s = CdjStatus::parse(&packet).expect("valid 292-byte packet");

        assert_eq!(s.packet_kind, StatusPacketKind::CdjStatus);
        assert_eq!(s.device_name, "XDJ-AZ");
        assert_eq!(s.firmware_version, "1.12");
        assert_eq!(s.deck, 1);
        assert_eq!(s.track_id, 88);
        assert_eq!(s.source_player, 1);
        assert_eq!(s.slot_raw, 7);
        assert_eq!(s.slot(), TrackSourceSlot::Usb2);
        assert_eq!(s.track_type_raw, 1);
        assert_eq!(s.track_type(), TrackType::Rekordbox);
        assert_eq!(s.play_state_raw, 3);
        assert_eq!(s.play_state(), PlayState1::Playing);
        assert!(s.on_air);
        assert!(s.sync);
        assert!(s.master);
        assert!(s.is_playing());
        assert_eq!(s.bpm100, Some(12_800));
        assert_eq!(s.beat_in_bar, 2);
        assert_eq!(s.beat_number, Some(33));
        assert_eq!(s.packet_number, 120);
        assert_eq!(s.master_handoff_to, None);
        assert!(!s.can_report_looping());
        assert_eq!(s.active_loop(), None);

        assert_eq!(
            s.format_status_line(),
            "1 88 1 7 1 3 true true true 12800 2 33 120"
        );
    }

    #[test]
    fn parse_absent_bpm_and_beat_sentinels_as_null() {
        let mut packet = build_packet(STANDARD_STATUS_PACKET_LEN);
        packet[0x28] = 0;
        packet[0x29] = 0;
        packet[0x2a] = 0;
        packet[0x2c..0x30].copy_from_slice(&0u32.to_be_bytes());
        packet[0x7b] = 0;
        packet[0x89] = 0x80;
        packet[0x92..0x94].copy_from_slice(&BPM_UNKNOWN_RAW.to_be_bytes());
        packet[0xa0..0xa4].copy_from_slice(&BEAT_NUMBER_UNKNOWN_RAW.to_be_bytes());
        packet[0xa6] = 0;

        let s = CdjStatus::parse(&packet).expect("valid unloaded deck packet");
        assert_eq!(s.bpm100, None);
        assert_eq!(s.beat_number, None);
        assert_eq!(s.effective_bpm(), None);
        assert_eq!(
            s.format_status_line(),
            "1 0 0 0 0 0 false false false null 0 null 120"
        );
    }

    #[test]
    fn parse_unsigned_track_id_above_i32_max() {
        let mut packet = build_packet(STANDARD_STATUS_PACKET_LEN);
        let large_id: u32 = 0x8000_0042;
        packet[0x2c..0x30].copy_from_slice(&large_id.to_be_bytes());

        let s = CdjStatus::parse(&packet).expect("valid packet with high-bit track id");
        assert_eq!(s.track_id, 2_147_483_714);
        assert!(s.format_status_line().starts_with("1 2147483714 "));
    }

    #[test]
    fn parse_lighting_packet_and_az_streaming_enums() {
        let mut packet = build_packet(STANDARD_STATUS_PACKET_LEN);
        packet[0x0a] = PACKET_TYPE_LIGHTING_STATUS;
        packet[0x29] = 14; // BEATPORT_LINK_STREAMING_AZ
        packet[0x2a] = 6; // STREAMING
        packet[0x9d] = 0x0b; // SLIPPING
        packet[0x9f] = 3; // handing master to deck 3

        let s = CdjStatus::parse(&packet).expect("valid lighting status packet");
        assert_eq!(s.packet_kind, StatusPacketKind::LightingStatus);
        assert_eq!(s.slot(), TrackSourceSlot::BeatportLinkStreamingAz);
        assert_eq!(s.track_type(), TrackType::Streaming);
        assert!(s.is_slipping());
        assert_eq!(s.master_handoff_to, Some(3));
    }

    #[test]
    fn parse_extended_loop_bounds_starting_at_zero() {
        let mut packet = build_packet(512);
        packet[0x7b] = 4; // LOOPING
        packet[0x1b6..0x1ba].copy_from_slice(&0u32.to_be_bytes());
        packet[0x1be..0x1c2].copy_from_slice(&31u32.to_be_bytes());
        packet[0x1c8..0x1ca].copy_from_slice(&4u16.to_be_bytes());

        let s = CdjStatus::parse(&packet).expect("valid 512-byte extended status");
        assert!(s.can_report_looping());
        assert!(s.is_looping());
        assert_eq!(
            s.active_loop(),
            Some(LoopBounds {
                start_ms: 0,
                end_ms: 2_031,
                beats: Some(4),
            })
        );
        assert_eq!(s.active_loop().unwrap().duration_ms(), Some(2_031));
    }

    #[test]
    fn parse_extended_loop_without_beat_count_at_exact_threshold() {
        let mut packet = build_packet(EXTENDED_LOOP_MIN_LEN);
        packet[0x7b] = 4; // LOOPING
        packet[0x1b6..0x1ba].copy_from_slice(&100u32.to_be_bytes());
        packet[0x1be..0x1c2].copy_from_slice(&162u32.to_be_bytes());
        packet[0x1c8..0x1ca].copy_from_slice(&0u16.to_be_bytes());

        let s = CdjStatus::parse(&packet).expect("valid 458-byte extended status");
        assert!(s.can_report_looping());
        assert_eq!(
            s.active_loop(),
            Some(LoopBounds {
                start_ms: 6_553,
                end_ms: 10_616,
                beats: None,
            })
        );
    }

    #[test]
    fn filter_out_loop_bounds_when_not_looping_or_emergency_or_short() {
        let mut packet = build_packet(512);
        packet[0x1b6..0x1ba].copy_from_slice(&10u32.to_be_bytes());
        packet[0x1be..0x1c2].copy_from_slice(&40u32.to_be_bytes());
        packet[0x1c8..0x1ca].copy_from_slice(&4u16.to_be_bytes());

        // Normal playing state: raw bounds exist, active_loop is None.
        packet[0x7b] = 3;
        let playing = CdjStatus::parse(&packet).unwrap();
        assert!(playing.raw_loop_bounds().is_some());
        assert_eq!(playing.active_loop(), None);

        // Emergency loop (0x12): distinct from active normal loop bounds.
        packet[0x7b] = 0x12;
        let emergency = CdjStatus::parse(&packet).unwrap();
        assert!(emergency.is_emergency_loop());
        assert!(!emergency.is_looping());
        assert_eq!(emergency.active_loop(), None);

        // Looping state with inverted or equal bounds: rejected.
        packet[0x7b] = 4;
        packet[0x1b6..0x1ba].copy_from_slice(&40u32.to_be_bytes());
        packet[0x1be..0x1c2].copy_from_slice(&40u32.to_be_bytes());
        let degenerate = CdjStatus::parse(&packet).unwrap();
        assert_eq!(degenerate.active_loop(), None);

        // Packet 1 byte below threshold (457 bytes): cannot report looping.
        let mut short_ext = build_packet(EXTENDED_LOOP_MIN_LEN - 1);
        short_ext[0x7b] = 4;
        let short_status = CdjStatus::parse(&short_ext).unwrap();
        assert!(!short_status.can_report_looping());
        assert_eq!(short_status.active_loop(), None);
    }

    #[test]
    fn reject_invalid_packets() {
        assert_eq!(
            CdjStatus::parse(&[0u8; MIN_STATUS_PACKET_LEN - 1]),
            Err(ParseError::TooShort {
                actual: MIN_STATUS_PACKET_LEN - 1,
                minimum: MIN_STATUS_PACKET_LEN,
            })
        );

        let mut bad_magic = build_packet(STANDARD_STATUS_PACKET_LEN);
        bad_magic[0] = b'X';
        assert_eq!(CdjStatus::parse(&bad_magic), Err(ParseError::InvalidMagic));

        let mut beat_packet = build_packet(STANDARD_STATUS_PACKET_LEN);
        beat_packet[0x0a] = 0x28;
        assert_eq!(
            CdjStatus::parse(&beat_packet),
            Err(ParseError::UnsupportedPacketType(0x28))
        );
    }

    #[test]
    fn pre_nexus_packet_infers_playing_without_flag_byte() {
        let mut packet = build_packet(MIN_STATUS_PACKET_LEN);
        packet[0x89] = 0; // ignored for < 0xd4
        packet[0x7b] = 4; // LOOPING
        let s = CdjStatus::parse(&packet).unwrap();
        assert!(s.is_playing());

        packet[0x7b] = 9; // SEARCHING
        packet[0x8b] = 0x7e; // STOPPED
        let stopped = CdjStatus::parse(&packet).unwrap();
        assert!(!stopped.is_playing());
    }
}
