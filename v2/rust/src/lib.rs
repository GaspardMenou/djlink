//! Offline passive PRO DJ LINK CDJ status packet decoder.
//!
//! This crate performs no network I/O and has no external dependencies.

pub mod status;

use std::error::Error;
use std::fmt;
use std::io::{self, Read, Write};

pub use status::{
    loop_position_raw_to_ms, CdjStatus, LoopBounds, ParseError, PlayState1, PlayState2,
    PlayState3, StatusPacketKind, TrackSourceSlot, TrackType, BEAT_NUMBER_UNKNOWN_RAW,
    BPM_UNKNOWN_RAW, EXTENDED_LOOP_MIN_LEN, FLAG_BPM_SYNC, FLAG_MASTER, FLAG_ON_AIR, FLAG_PLAYING,
    FLAG_SYNCED, MASTER_HANDOFF_NONE, MIN_STATUS_PACKET_LEN, NEXUS_FLAGS_MIN_LEN, NOMINAL_PITCH,
    PACKET_TYPE_CDJ_STATUS, PACKET_TYPE_LIGHTING_STATUS, PROLINK_MAGIC, STANDARD_STATUS_PACKET_LEN,
};

/// Error returned while decoding a stream of fixed-size status packets.
#[derive(Debug)]
pub enum StreamError {
    InvalidRecordLength { actual: usize, minimum: usize },
    Io(io::Error),
    Parse { index: usize, source: ParseError },
}

impl fmt::Display for StreamError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidRecordLength { actual, minimum } => write!(
                f,
                "invalid fixed record length: {} bytes (minimum {})",
                actual, minimum
            ),
            Self::Io(err) => write!(f, "I/O error while reading status stream: {}", err),
            Self::Parse { index, source } => {
                write!(f, "invalid status packet at index {}: {}", index, source)
            }
        }
    }
}

impl Error for StreamError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            Self::InvalidRecordLength { .. } => None,
            Self::Io(err) => Some(err),
            Self::Parse { source, .. } => Some(source),
        }
    }
}

impl From<io::Error> for StreamError {
    fn from(err: io::Error) -> Self {
        Self::Io(err)
    }
}

/// Decodes consecutive fixed-size PRO DJ LINK status packets from `reader` and writes one
/// 13-field line per packet to `writer`, returning the number of decoded records.
///
/// The 13 fields match `scripts/protocol/StatusReader.java` and `scripts/protocol/compare.py`:
/// `deck trackId sourcePlayer slot trackType playState onAir sync master bpm100 beatInBar beatNumber packet`.
pub fn decode_fixed_stream<R: Read, W: Write>(
    mut reader: R,
    mut writer: W,
    record_len: usize,
) -> Result<usize, StreamError> {
    if record_len < MIN_STATUS_PACKET_LEN {
        return Err(StreamError::InvalidRecordLength {
            actual: record_len,
            minimum: MIN_STATUS_PACKET_LEN,
        });
    }

    let mut buffer = vec![0u8; record_len];
    let mut count = 0usize;

    while read_exact_or_eof(&mut reader, &mut buffer)? {
        let status = CdjStatus::parse(&buffer).map_err(|source| StreamError::Parse {
            index: count,
            source,
        })?;
        status.write_status_line(&mut writer)?;
        count += 1;
    }

    writer.flush()?;
    Ok(count)
}

fn read_exact_or_eof<R: Read>(reader: &mut R, buf: &mut [u8]) -> io::Result<bool> {
    let mut offset = 0;
    while offset < buf.len() {
        match reader.read(&mut buf[offset..]) {
            Ok(0) => {
                if offset == 0 {
                    return Ok(false);
                }
                return Err(io::Error::new(
                    io::ErrorKind::UnexpectedEof,
                    format!(
                        "truncated status record: got {} bytes, expected {}",
                        offset,
                        buf.len()
                    ),
                ));
            }
            Ok(n) => offset += n,
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(err),
        }
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_record(deck: u8, packet_num: u32, bpm: u16, beat: u32) -> Vec<u8> {
        let mut p = vec![0u8; STANDARD_STATUS_PACKET_LEN];
        p[0..10].copy_from_slice(PROLINK_MAGIC);
        p[0x0a] = PACKET_TYPE_CDJ_STATUS;
        p[0x21] = deck;
        p[0x28] = 1;
        p[0x29] = 7;
        p[0x2a] = 1;
        p[0x2c..0x30].copy_from_slice(&42u32.to_be_bytes());
        p[0x7b] = 3;
        p[0x89] = FLAG_PLAYING | FLAG_MASTER;
        p[0x92..0x94].copy_from_slice(&bpm.to_be_bytes());
        p[0xa0..0xa4].copy_from_slice(&beat.to_be_bytes());
        p[0xa6] = 1;
        p[0xc8..0xcc].copy_from_slice(&packet_num.to_be_bytes());
        p
    }

    #[test]
    fn decode_fixed_stream_emits_lines_for_multiple_records() {
        let mut input = Vec::new();
        input.extend_from_slice(&sample_record(1, 10, 12_000, 100));
        input.extend_from_slice(&sample_record(
            2,
            11,
            BPM_UNKNOWN_RAW,
            BEAT_NUMBER_UNKNOWN_RAW,
        ));

        let mut output = Vec::new();
        let count = decode_fixed_stream(&input[..], &mut output, STANDARD_STATUS_PACKET_LEN)
            .expect("valid stream");

        assert_eq!(count, 2);
        let text = String::from_utf8(output).expect("utf-8 output");
        assert_eq!(
            text,
            "1 42 1 7 1 3 false false true 12000 1 100 10\n\
             2 42 1 7 1 3 false false true null 1 null 11\n"
        );
    }

    #[test]
    fn decode_fixed_stream_rejects_truncated_tail() {
        let mut input = sample_record(1, 1, 12_000, 1);
        input.extend_from_slice(&[0u8; 17]);

        let mut output = Vec::new();
        let err = decode_fixed_stream(&input[..], &mut output, STANDARD_STATUS_PACKET_LEN)
            .expect_err("truncated trailing record must fail");

        match err {
            StreamError::Io(io_err) => assert_eq!(io_err.kind(), io::ErrorKind::UnexpectedEof),
            other => panic!("unexpected error variant: {:?}", other),
        }
    }
}
