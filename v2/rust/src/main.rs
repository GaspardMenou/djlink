use std::io::{self, BufReader, BufWriter};
use std::process;

use djlink_status::{decode_fixed_stream, STANDARD_STATUS_PACKET_LEN};

fn main() {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let reader = BufReader::new(stdin.lock());
    let writer = BufWriter::new(stdout.lock());

    if let Err(err) = decode_fixed_stream(reader, writer, STANDARD_STATUS_PACKET_LEN) {
        eprintln!("djlink-status: {}", err);
        process::exit(1);
    }
}
