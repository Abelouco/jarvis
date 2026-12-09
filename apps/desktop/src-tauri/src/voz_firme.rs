//! Motor do Tom Firme. O Python portátil sintetiza localmente e não grava áudio.
use std::io::{BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{mpsc, Mutex};
use std::time::Duration;

const SCRIPT: &str = include_str!("voz_firme_worker.py");
const LIMITE_WAV: usize = 8 * 1024 * 1024;
const PRAZO_ABRIR: Duration = Duration::from_secs(15);
const PRAZO_FALA: Duration = Duration::from_secs(26);
static FIRME: Mutex<Option<Firme>> = Mutex::new(None);

struct Firme {
    processo: Child,
    entrada: ChildStdin,
    blocos: mpsc::Receiver<Result<Vec<u8>, String>>,
    pasta: PathBuf,
}

impl Drop for Firme {
    fn drop(&mut self) {
        // Só o processo filho aberto por este motor, não outros processos Python.
        let _ = self.processo.kill();
        let _ = self.processo.wait();
    }
}

pub(crate) fn pasta_firme(base: &Path) -> PathBuf {
    base.join("firme-v1")
}

pub(crate) fn disponivel(base: &Path) -> bool {
    let p = pasta_firme(base);
    ["python.exe", "modelo.onnx", "voices.bin", "pronto-v1"]
        .iter()
        .all(|nome| p.join(nome).is_file())
}

fn abrir(p: &Path) -> Result<Firme, String> {
    let mut processo = super::voz::sem_janela(
        Command::new(p.join("python.exe"))
            .current_dir(p)
            .args(["-B", "-X", "utf8", "-c", SCRIPT])
            .arg(p)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null()),
    )
    .spawn()
    .map_err(|e| e.to_string())?;
    let entrada = processo.stdin.take().expect("stdin com pipe");
    let mut saida = BufReader::new(processo.stdout.take().expect("stdout com pipe"));
    let (tx, blocos) = mpsc::sync_channel(1);
    let motor = Firme { processo, entrada, blocos, pasta: p.to_path_buf() };
    std::thread::spawn(move || {
        let erro = |e: std::io::Error| e.to_string();
        let ler = || -> Result<(), String> {
            let mut pronto = [0; 7];
            saida.read_exact(&mut pronto).map_err(erro)?;
            if &pronto != b"FIRME1\n" {
                return Err("protocolo do Tom Firme incompatível".into());
            }
            if tx.send(Ok(Vec::new())).is_err() { return Ok(()); }
            loop {
                let mut cab = [0; 4];
                saida.read_exact(&mut cab).map_err(erro)?;
                let n = u32::from_le_bytes(cab) as usize;
                if n > LIMITE_WAV {
                    return Err("áudio do Tom Firme passou do limite".into());
                }
                let mut wav = vec![0; n];
                saida.read_exact(&mut wav).map_err(erro)?;
                if tx.send(Ok(wav)).is_err() { return Ok(()); }
            }
        };
        let mut ler = ler;
        if let Err(e) = ler() { let _ = tx.send(Err(e)); }
    });
    motor.receber(PRAZO_ABRIR)?;
    Ok(motor)
}

impl Firme {
    fn receber(&self, prazo: Duration) -> Result<Vec<u8>, String> {
        self.blocos.recv_timeout(prazo).map_err(|_| "motor Tom Firme não respondeu".to_string())?
    }

    fn falar(&mut self, texto: &str) -> Result<Vec<u8>, String> {
        let linha = serde_json::json!({ "texto": texto });
        writeln!(self.entrada, "{linha}").and_then(|_| self.entrada.flush()).map_err(|e| e.to_string())?;
        let wav = self.receber(PRAZO_FALA)?;
        if wav.len() < 44 || &wav[..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
            return Err("o Tom Firme não devolveu um WAV válido".into());
        }
        Ok(wav)
    }
}

pub(crate) fn executar(base: &Path, texto: Option<&str>) -> Result<Vec<u8>, String> {
    if !disponivel(base) { return Err("Tom Firme não instalado".into()); }
    let p = pasta_firme(base);
    let mut motor = FIRME.lock().map_err(|_| "motor Tom Firme travado".to_string())?;
    if !motor.as_ref().is_some_and(|m| m.pasta == p) {
        *motor = None;
        *motor = Some(abrir(&p)?);
    }
    let Some(texto) = texto else { return Ok(Vec::new()); };
    let r = motor.as_mut().expect("motor inicializado").falar(texto);
    if r.is_err() { *motor = None; }
    r
}
