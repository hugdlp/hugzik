// bliss-analyze <fichier.wav>... : une ligne JSON par fichier, {"path", "analysis": [f32; N]} ou {"path", "error"}.
use bliss_audio::decoder::{Decoder as DecoderTrait, DefaultDecoder as Decoder};
use serde_json::json;
use std::env;

fn main() {
    for path in env::args().skip(1) {
        let line = match Decoder::song_from_path(&path) {
            Ok(song) => json!({ "path": path, "analysis": song.analysis.as_vec() }),
            Err(e) => json!({ "path": path, "error": e.to_string() }),
        };
        println!("{line}");
    }
}
