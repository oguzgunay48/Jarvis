// Sesli Mod — hologram HUD arayüzü (Patron için; özgün tasarım, bilimkurgu asistan ekranlarından esinlenildi).
// Eller serbest: konuşmaya başlayınca dinler, susunca gönderir; cevap cümle cümle sesli okunur.
// Konuşma tanıma Jarvis sunucusunda yerel (faster-whisper); beyin seçili yerel model.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowLeft, Mic, MicOff, Send, Square, RotateCcw } from 'lucide-react';
import { transcribeAudio, synthesizeSpeech } from '../lib/api';
import { streamChat } from '../lib/sse';
import { useAppStore } from '../lib/store';

type Durum = 'kapali' | 'bekliyor' | 'dinliyor' | 'dusunuyor' | 'konusuyor';
type SesKaynagi = 'tarayici' | 'sunucu' | 'kapali';
interface Satir { kim: 'Patron' | 'Jarvis' | 'sistem'; metin: string }

const ETIKET: Record<Durum, string> = {
  kapali: 'MİKROFON KAPALI',
  bekliyor: 'SİZİ BEKLİYORUM',
  dinliyor: 'DİNLİYORUM',
  dusunuyor: 'DÜŞÜNÜYORUM',
  konusuyor: 'KONUŞUYORUM',
};
// [ana renk, vurgu rengi]
const RENK: Record<Durum, [string, string]> = {
  kapali: ['#2b6f86', '#1d4a5a'],
  bekliyor: ['#3fc6ee', '#1f7fa0'],
  dinliyor: ['#5ff0ff', '#2bd2ff'],
  dusunuyor: ['#ffb84a', '#3fc6ee'],
  konusuyor: ['#7ff6ff', '#3fc6ee'],
};

const SISTEM = [
  "Sen Jarvis'sin: Patron'un (Oğuz, RF tasarım mühendisi) kişisel asistanı.",
  'Türkçe konuş. Cevabın sesli okunacak: kısa (çoğu zaman 1-3 cümle), düz cümleler kur;',
  'markdown, liste, tablo, emoji kullanma. Patron\'a "Patron" de. Emin değilsen söyle, uydurma.',
].join(' ');

const SUSMA_MS = 1200;      // bu kadar sessizlik = cümle bitti
const BASLAMA_MS = 120;     // bu kadar ses = konuşma başladı
const EN_UZUN_MS = 30000;
// Whisper'ın sessizlikte uydurduğu bilinen Türkçe kalıplar
const HALUSINASYON = /altyaz[ıi]|izledi[ğg]iniz i[çc]in|abone ol|g[öo]r[üu][şs][üu]r[üu]z|bir sonraki videoda/i;

function ayarOku(): SesKaynagi {
  try {
    const v = localStorage.getItem('hud-ses');
    if (v === 'tarayici' || v === 'sunucu' || v === 'kapali') return v;
  } catch { /* gizli pencere vb. */ }
  return 'tarayici';
}
function ayarYaz(v: SesKaynagi) {
  try { localStorage.setItem('hud-ses', v); } catch { /* yok say */ }
}

function cumlelereBol(tampon: string): [string[], string] {
  const parcalar = tampon.split(/(?<=[.!?…])\s+|\n+/);
  const kalan = parcalar.pop() ?? '';
  return [parcalar.map((p) => p.trim()).filter(Boolean), kalan];
}
function temizle(metin: string): string {
  return metin
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
    .replace(/[*_#`>|]+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();
}
function turkceSes(): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null;
  const sesler = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('tr'));
  return sesler.find((v) => v.localService) ?? sesler[0] ?? null;
}

// ------------------------------------------------------------------ çizim
function ciz(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, durum: Durum,
             seviye: number, frekans: Uint8Array | null) {
  const [ana, vurgu] = RENK[durum];
  const cx = w / 2;
  const cy = h / 2;
  const R = Math.min(w, h) * 0.36;
  ctx.clearRect(0, 0, w, h);
  ctx.lineCap = 'round';

  // dış çerçeve: ince çember + derece işaretleri
  ctx.strokeStyle = vurgu;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.22, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 180; i++) {
    const a = (i / 180) * Math.PI * 2 + t * 0.00005;
    const uzun = i % 15 === 0;
    const r1 = R * 1.22;
    const r2 = r1 - (uzun ? R * 0.06 : R * 0.025);
    ctx.globalAlpha = uzun ? 0.7 : 0.3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    ctx.stroke();
  }

  // dış dönen yaylar (3 parça)
  const hiz = durum === 'dusunuyor' ? 0.0012 : 0.00025;
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = ana;
  ctx.lineWidth = R * 0.025;
  for (let i = 0; i < 3; i++) {
    const bas = t * hiz + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.08, bas, bas + Math.PI * 0.42);
    ctx.stroke();
  }

  // ses çubukları (frekans halkası)
  const N = 72;
  ctx.lineWidth = Math.max(1.5, R * 0.012);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 - Math.PI / 2;
    let v = 0;
    if (frekans && frekans.length) {
      const k = Math.floor((Math.abs(i - N / 2) / (N / 2)) * frekans.length * 0.45);
      v = frekans[k] / 255;
    } else {
      v = seviye * (0.6 + 0.4 * Math.sin(t * 0.008 + i * 0.7));
    }
    const r1 = R * 0.9;
    const r2 = r1 + R * (0.02 + 0.22 * v);
    ctx.globalAlpha = 0.35 + 0.65 * v;
    ctx.strokeStyle = ana;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    ctx.stroke();
  }

  // orta halka: kesik bölmeler, ters yönde
  ctx.lineWidth = R * 0.05;
  ctx.strokeStyle = vurgu;
  for (let i = 0; i < 12; i++) {
    const bas = -t * 0.0004 + (i * Math.PI * 2) / 12;
    ctx.globalAlpha = i % 3 === 0 ? 0.9 : 0.4;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.72, bas, bas + Math.PI / 9);
    ctx.stroke();
  }

  // düşünürken tarama ışığı
  if (durum === 'dusunuyor') {
    const a = t * 0.004;
    const g = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 0.85);
    g.addColorStop(0, 'rgba(255,184,74,0)');
    g.addColorStop(1, 'rgba(255,184,74,0.45)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R * 0.85, a, a + 0.6);
    ctx.closePath();
    ctx.fill();
  }

  // iç ince halkalar
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = ana;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([R * 0.02, R * 0.03]);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.5, t * 0.0006, t * 0.0006 + Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // çekirdek: sese göre büyüyen parlak küre
  const nabiz = 1 + 0.06 * Math.sin(t * 0.003) + 0.35 * seviye;
  const rc = R * 0.34 * nabiz;
  const parlak = ctx.createRadialGradient(cx, cy, 0, cx, cy, rc * 1.9);
  parlak.addColorStop(0, 'rgba(235,255,255,0.95)');
  parlak.addColorStop(0.25, ana);
  parlak.addColorStop(0.6, 'rgba(40,160,210,0.25)');
  parlak.addColorStop(1, 'rgba(40,160,210,0)');
  ctx.globalAlpha = durum === 'kapali' ? 0.45 : 1;
  ctx.fillStyle = parlak;
  ctx.beginPath();
  ctx.arc(cx, cy, rc * 1.9, 0, Math.PI * 2);
  ctx.fill();
  // çekirdek iç üçgen-çizgi deseni (özgün)
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = '#eaffff';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 6; i++) {
    const a = t * 0.0005 + (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * rc * 0.35, cy + Math.sin(a) * rc * 0.35);
    ctx.lineTo(cx + Math.cos(a) * rc * 0.95, cy + Math.sin(a) * rc * 0.95);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------ sayfa
export function HudPage() {
  const navigate = useNavigate();
  const model = useAppStore((s) => s.selectedModel) || 'default';
  const [durum, setDurum] = useState<Durum>('kapali');
  const [satirlar, setSatirlar] = useState<Satir[]>([
    { kim: 'sistem', metin: 'Çekirdeğe ya da mikrofona dokun, sonra konuş. Sustuğunda gönderirim.' },
  ]);
  const [yazi, setYazi] = useState('');
  const [sesKaynagi, setSesKaynagi] = useState<SesKaynagi>(ayarOku);
  const [saat, setSaat] = useState(() => new Date());

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const durumRef = useRef<Durum>('kapali');
  const seviyeRef = useRef(0);
  const frekansRef = useRef<Uint8Array | null>(null);
  const akisRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const micAnalizRef = useRef<AnalyserNode | null>(null);
  const cikisAnalizRef = useRef<AnalyserNode | null>(null);
  const kayitRef = useRef<MediaRecorder | null>(null);
  const parcalarRef = useRef<Blob[]>([]);
  const gecmisRef = useRef<Array<{ role: string; content: string }>>([]);
  const sesKuyruguRef = useRef<string[]>([]);
  const caliyorRef = useRef(false);
  const akisBittiRef = useRef(true);
  const sesElemRef = useRef<HTMLAudioElement | null>(null);
  const iptalRef = useRef<AbortController | null>(null);
  const sesKaynagiRef = useRef<SesKaynagi>(sesKaynagi);

  const durumDegis = useCallback((d: Durum) => { durumRef.current = d; setDurum(d); }, []);
  const ekle = useCallback((s: Satir) => setSatirlar((x) => [...x.slice(-30), s]), []);

  useEffect(() => { sesKaynagiRef.current = sesKaynagi; ayarYaz(sesKaynagi); }, [sesKaynagi]);
  useEffect(() => { const i = setInterval(() => setSaat(new Date()), 1000); return () => clearInterval(i); }, []);
  useEffect(() => {   // tarayıcı seslerini önceden yükle
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.getVoices();
  }, []);

  // ---- çizim döngüsü
  useEffect(() => {
    let kare = 0;
    const tampon = new Uint8Array(512);
    const zaman = new Uint8Array(1024);
    const dongu = (t: number) => {
      const c = canvasRef.current;
      if (c) {
        const dpr = window.devicePixelRatio || 1;
        const w = c.clientWidth;
        const h = c.clientHeight;
        if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
          c.width = Math.round(w * dpr);
          c.height = Math.round(h * dpr);
        }
        const g = c.getContext('2d');
        const d = durumRef.current;
        const analiz = d === 'konusuyor' ? cikisAnalizRef.current : micAnalizRef.current;
        if (analiz && d !== 'kapali') {
          analiz.getByteFrequencyData(tampon);
          frekansRef.current = tampon;
          if (d !== 'konusuyor') {
            analiz.getByteTimeDomainData(zaman);
            let toplam = 0;
            for (let i = 0; i < zaman.length; i++) { const v = (zaman[i] - 128) / 128; toplam += v * v; }
            seviyeRef.current = Math.min(1, Math.sqrt(toplam / zaman.length) * 4);
          }
        } else {
          frekansRef.current = null;
        }
        if (d === 'konusuyor' && !cikisAnalizRef.current) {   // tarayıcı sesi: analiz yok, nabız taklidi
          seviyeRef.current = 0.35 + 0.25 * Math.sin(t * 0.02);
        }
        if (g) {
          g.setTransform(dpr, 0, 0, dpr, 0, 0);
          ciz(g, w, h, t, d, seviyeRef.current, d === 'konusuyor' && !cikisAnalizRef.current ? null : frekansRef.current);
        }
      }
      kare = requestAnimationFrame(dongu);
    };
    kare = requestAnimationFrame(dongu);
    return () => cancelAnimationFrame(kare);
  }, []);

  // ---- sesli okuma kuyruğu
  const sonrakiniOku = useCallback(async () => {
    if (caliyorRef.current) return;
    const cumle = sesKuyruguRef.current.shift();
    if (!cumle) {
      if (durumRef.current === 'konusuyor') {
        cikisAnalizRef.current = null;
        if (akisBittiRef.current) durumDegis(akisRef.current ? 'bekliyor' : 'kapali');
        else durumDegis('dusunuyor');          // cevabın devamı bekleniyor
      }
      return;
    }
    caliyorRef.current = true;
    durumDegis('konusuyor');
    const bitti = () => { caliyorRef.current = false; void sonrakiniOku(); };
    const kaynak = sesKaynagiRef.current;
    const trSes = turkceSes();
    if (kaynak === 'tarayici' && trSes) {
      cikisAnalizRef.current = null;
      const u = new SpeechSynthesisUtterance(cumle);
      u.voice = trSes;
      u.lang = trSes.lang;
      u.rate = 1.05;
      u.onend = bitti;
      u.onerror = bitti;
      speechSynthesis.speak(u);
      return;
    }
    try {   // sunucu sesi (Jarvis'in TTS motoru): çekirdek sesin dalgasıyla oynar
      const blob = await synthesizeSpeech(cumle);
      const el = sesElemRef.current ?? new Audio();
      sesElemRef.current = el;
      el.src = URL.createObjectURL(blob);
      const ac = ctxRef.current;
      if (ac && !(el as HTMLAudioElement & { _bagli?: boolean })._bagli) {
        const src = ac.createMediaElementSource(el);
        const an = ac.createAnalyser();
        an.fftSize = 1024;
        src.connect(an);
        an.connect(ac.destination);
        (el as HTMLAudioElement & { _bagli?: boolean; _analiz?: AnalyserNode })._bagli = true;
        (el as HTMLAudioElement & { _analiz?: AnalyserNode })._analiz = an;
      }
      cikisAnalizRef.current = (el as HTMLAudioElement & { _analiz?: AnalyserNode })._analiz ?? null;
      el.onended = bitti;
      el.onerror = bitti;
      await el.play();
    } catch (e) {
      ekle({ kim: 'sistem', metin: `Ses çalınamadı: ${e instanceof Error ? e.message : String(e)}` });
      bitti();
    }
  }, [durumDegis, ekle]);

  const sustur = useCallback(() => {
    sesKuyruguRef.current = [];
    iptalRef.current?.abort();
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    sesElemRef.current?.pause();
    caliyorRef.current = false;
    akisBittiRef.current = true;
    cikisAnalizRef.current = null;
    durumDegis(akisRef.current ? 'bekliyor' : 'kapali');
  }, [durumDegis]);

  // ---- soruyu modele gönder, cevabı cümle cümle oku
  const sor = useCallback(async (metin: string) => {
    ekle({ kim: 'Patron', metin });
    durumDegis('dusunuyor');
    gecmisRef.current = [...gecmisRef.current.slice(-10), { role: 'user', content: metin }];
    const iptal = new AbortController();
    iptalRef.current = iptal;
    akisBittiRef.current = false;
    let tampon = '';
    let tam = '';
    const sesli = sesKaynagiRef.current !== 'kapali';
    try {
      for await (const ev of streamChat({
        model, stream: true, temperature: 0.4, max_tokens: 600,
        messages: [{ role: 'system', content: SISTEM }, ...gecmisRef.current],
      }, iptal.signal)) {
        if (ev.event) continue;   // ajan/araç olayları
        let parca = '';
        try { parca = JSON.parse(ev.data).choices?.[0]?.delta?.content ?? ''; } catch { continue; }
        if (!parca) continue;
        tam += parca;
        tampon += parca;
        if (tampon.includes('<think>') && !tampon.includes('</think>')) continue;
        tampon = tampon.replace(/<think>[\s\S]*?<\/think>/g, '');
        const [cumleler, kalan] = cumlelereBol(tampon);
        tampon = kalan;
        if (sesli) {
          for (const c of cumleler.map(temizle).filter(Boolean)) {
            sesKuyruguRef.current.push(c);
            void sonrakiniOku();
          }
        }
      }
      const son = temizle(tampon);
      if (sesli && son) { sesKuyruguRef.current.push(son); }
    } catch (e) {
      if (!iptal.signal.aborted) ekle({ kim: 'sistem', metin: `Cevap alınamadı: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      akisBittiRef.current = true;
    }
    const cevap = temizle(tam);
    if (cevap) {
      ekle({ kim: 'Jarvis', metin: cevap });
      gecmisRef.current = [...gecmisRef.current, { role: 'assistant', content: cevap }];
    }
    if (sesli && cevap) void sonrakiniOku();
    else if (!caliyorRef.current) durumDegis(akisRef.current ? 'bekliyor' : 'kapali');
  }, [model, durumDegis, ekle, sonrakiniOku]);

  // ---- kayıt bitti: yazıya çevir
  const kaydiIsle = useCallback(async (blob: Blob) => {
    if (blob.size < 2000) { durumDegis('bekliyor'); return; }
    durumDegis('dusunuyor');
    try {
      const r = await transcribeAudio(blob, 'kayit.webm', { language: 'tr' });
      const metin = (r.text || '').trim();
      if (!metin || HALUSINASYON.test(metin)) {
        if (metin) ekle({ kim: 'sistem', metin: `Duydum ama komut saymadım: "${metin}"` });
        durumDegis(akisRef.current ? 'bekliyor' : 'kapali');
        return;
      }
      await sor(metin);
    } catch (e) {
      ekle({ kim: 'sistem', metin: `Ses yazıya çevrilemedi: ${e instanceof Error ? e.message : String(e)}` });
      durumDegis(akisRef.current ? 'bekliyor' : 'kapali');
    }
  }, [durumDegis, ekle, sor]);

  // ---- mikrofon + konuşma algılama
  const mikrofonuAc = useCallback(async () => {
    if (akisRef.current) return;
    try {
      const akis = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      akisRef.current = akis;
      const ac = ctxRef.current ?? new AudioContext();
      ctxRef.current = ac;
      if (ac.state === 'suspended') await ac.resume();
      const src = ac.createMediaStreamSource(akis);
      const an = ac.createAnalyser();
      an.fftSize = 1024;
      src.connect(an);
      micAnalizRef.current = an;
      durumDegis('bekliyor');
    } catch (e) {
      ekle({ kim: 'sistem', metin: `Mikrofona erişilemedi: ${e instanceof Error ? e.message : String(e)}` });
    }
  }, [durumDegis, ekle]);

  const mikrofonuKapat = useCallback(() => {
    if (kayitRef.current?.state === 'recording') kayitRef.current.stop();
    akisRef.current?.getTracks().forEach((t) => t.stop());
    akisRef.current = null;
    micAnalizRef.current = null;
    if (durumRef.current === 'bekliyor' || durumRef.current === 'dinliyor') durumDegis('kapali');
  }, [durumDegis]);

  useEffect(() => {   // enerji tabanlı konuşma algılama (VAD)
    let taban = 0.02;
    let sesliMs = 0;
    let sessizMs = 0;
    let kayitBas = 0;
    let onceki = performance.now();
    const i = setInterval(() => {
      const simdi = performance.now();
      const dt = simdi - onceki;
      onceki = simdi;
      const d = durumRef.current;
      const sv = seviyeRef.current;
      if (!akisRef.current || (d !== 'bekliyor' && d !== 'dinliyor')) return;
      if (d === 'bekliyor') taban = taban * 0.98 + sv * 0.02;
      const esik = Math.max(0.06, taban * 2.5);
      if (d === 'bekliyor') {
        sesliMs = sv > esik ? sesliMs + dt : 0;
        if (sesliMs >= BASLAMA_MS) {
          const tur = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
          const kayit = new MediaRecorder(akisRef.current, tur ? { mimeType: tur } : undefined);
          parcalarRef.current = [];
          kayit.ondataavailable = (e) => { if (e.data.size) parcalarRef.current.push(e.data); };
          kayit.onstop = () => { void kaydiIsle(new Blob(parcalarRef.current, { type: 'audio/webm' })); };
          kayit.start(250);
          kayitRef.current = kayit;
          kayitBas = simdi;
          sessizMs = 0;
          durumDegis('dinliyor');
        }
      } else {
        sessizMs = sv > esik * 0.8 ? 0 : sessizMs + dt;
        if (sessizMs >= SUSMA_MS || simdi - kayitBas > EN_UZUN_MS) {
          sesliMs = 0;
          if (kayitRef.current?.state === 'recording') kayitRef.current.stop();
        }
      }
    }, 50);
    return () => clearInterval(i);
  }, [durumDegis, kaydiIsle]);

  useEffect(() => () => { mikrofonuKapat(); sustur(); void ctxRef.current?.close(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const cekirdegeTikla = () => {
    if (durum === 'konusuyor' || durum === 'dusunuyor') { sustur(); return; }
    if (akisRef.current) mikrofonuKapat(); else void mikrofonuAc();
  };
  const yaziGonder = () => {
    const m = yazi.trim();
    if (!m || durum === 'dusunuyor') return;
    setYazi('');
    void sor(m);
  };
  const [ana] = RENK[durum];
  const trVar = typeof speechSynthesis !== 'undefined' && !!turkceSes();

  return (
    <div className="hud-kok">
      <style>{HUD_CSS}</style>
      <div className="hud-izgara" />

      <header className="hud-ust">
        <button className="hud-dugme" onClick={() => navigate('/')} title="Sohbete dön"><ArrowLeft size={16} /> SOHBET</button>
        <div className="hud-baslik">
          <span className="hud-logo">JARVIS</span>
          <span className="hud-alt">SESLİ MOD · {model.toUpperCase()}</span>
        </div>
        <div className="hud-saat">
          <div>{saat.toLocaleTimeString('tr-TR')}</div>
          <div className="hud-alt">{saat.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        </div>
      </header>

      <main className="hud-orta">
        <canvas ref={canvasRef} className="hud-tuval" onClick={cekirdegeTikla} title="Dokun: mikrofon aç/kapat · konuşurken: sustur" />
        <div className="hud-durum" style={{ color: ana, textShadow: `0 0 12px ${ana}` }}>{ETIKET[durum]}</div>
      </main>

      <aside className="hud-panel hud-sol">
        <div className="hud-panel-baslik">KONUŞMA</div>
        <div className="hud-dokum">
          {satirlar.map((s, i) => (
            <div key={i} className={`hud-satir hud-${s.kim}`}>
              {s.kim !== 'sistem' && <span className="hud-kim">{s.kim.toUpperCase()}</span>}
              <span>{s.metin}</span>
            </div>
          ))}
        </div>
      </aside>

      <aside className="hud-panel hud-sag">
        <div className="hud-panel-baslik">SİSTEM</div>
        <div className="hud-bilgi"><span>MODEL</span><b>{model}</b></div>
        <div className="hud-bilgi"><span>MİKROFON</span><b>{durum === 'kapali' ? 'KAPALI' : 'AÇIK'}</b></div>
        <div className="hud-bilgi"><span>KONUŞMA</span><b>{Math.floor(gecmisRef.current.length / 2)} TUR</b></div>
        <div className="hud-panel-baslik" style={{ marginTop: 16 }}>SES</div>
        <div className="hud-secim">
          {(['tarayici', 'sunucu', 'kapali'] as SesKaynagi[]).map((k) => (
            <button key={k} className={`hud-dugme ${sesKaynagi === k ? 'hud-secili' : ''}`} onClick={() => setSesKaynagi(k)}>
              {k === 'tarayici' ? 'WINDOWS' : k === 'sunucu' ? 'JARVIS' : 'SESSİZ'}
            </button>
          ))}
        </div>
        <div className="hud-not">
          {sesKaynagi === 'tarayici' && !trVar
            ? 'Windows Türkçe sesi bulunamadı; Jarvis sesi kullanılacak. Windows Ayarlar > Saat ve dil > Konuşma bölümünden Türkçe ses ekleyebilirsin.'
            : sesKaynagi === 'sunucu'
              ? 'Jarvis\'in yerel sesi Türkçeyi aksanlı okuyabilir.'
              : sesKaynagi === 'tarayici' ? 'Windows\'un Türkçe sesi kullanılıyor.' : 'Cevaplar sadece yazılır.'}
        </div>
      </aside>

      <footer className="hud-alt-bar">
        <button className="hud-dugme hud-yuvarlak" onClick={cekirdegeTikla} title="Mikrofon">
          {durum === 'kapali' ? <MicOff size={18} /> : <Mic size={18} />}
        </button>
        <input
          className="hud-giris"
          value={yazi}
          onChange={(e) => setYazi(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') yaziGonder(); }}
          placeholder="Yaz ya da konuş…"
        />
        <button className="hud-dugme" onClick={yaziGonder} title="Gönder"><Send size={16} /></button>
        <button className="hud-dugme" onClick={sustur} title="Sustur"><Square size={16} /> SUSTUR</button>
        <button className="hud-dugme" onClick={() => { gecmisRef.current = []; setSatirlar([]); }} title="Yeni konuşma"><RotateCcw size={16} /></button>
      </footer>
    </div>
  );
}

const HUD_CSS = `
.hud-kok { position: fixed; inset: 0; overflow: hidden; color: #bfefff; z-index: 40;
  font-family: 'Geist Variable', ui-sans-serif, system-ui, sans-serif; letter-spacing: .04em;
  background: radial-gradient(ellipse at 50% 45%, #0b2a3a 0%, #061620 45%, #020a10 100%); }
.hud-izgara { position: absolute; inset: 0; pointer-events: none; opacity: .18;
  background-image: linear-gradient(rgba(63,198,238,.25) 1px, transparent 1px), linear-gradient(90deg, rgba(63,198,238,.25) 1px, transparent 1px);
  background-size: 48px 48px; mask-image: radial-gradient(ellipse at center, #000 30%, transparent 75%); }
.hud-ust { position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: center; justify-content: space-between;
  padding: 16px 22px; z-index: 2; }
.hud-baslik { text-align: center; }
.hud-logo { display: block; font-size: 22px; font-weight: 700; letter-spacing: .5em; color: #7ff6ff; text-shadow: 0 0 14px rgba(63,198,238,.9); }
.hud-alt { font-size: 11px; color: #6fb7cc; letter-spacing: .18em; }
.hud-saat { text-align: right; font-variant-numeric: tabular-nums; font-size: 18px; color: #9feeff; }
.hud-orta { position: absolute; inset: 70px 0 84px 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.hud-tuval { width: min(72vh, 62vw); height: min(72vh, 62vw); cursor: pointer; }
.hud-durum { margin-top: 6px; font-size: 14px; letter-spacing: .45em; font-weight: 600; }
.hud-panel { position: absolute; top: 90px; width: 270px; max-height: calc(100% - 200px); padding: 14px 16px; z-index: 2;
  background: linear-gradient(180deg, rgba(10,40,55,.55), rgba(5,20,30,.35)); border: 1px solid rgba(63,198,238,.28);
  clip-path: polygon(0 12px, 12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%); backdrop-filter: blur(4px); }
.hud-sol { left: 22px; display: flex; flex-direction: column; }
.hud-sag { right: 22px; }
.hud-panel-baslik { font-size: 11px; letter-spacing: .3em; color: #3fc6ee; border-bottom: 1px solid rgba(63,198,238,.25); padding-bottom: 6px; margin-bottom: 10px; }
.hud-dokum { overflow-y: auto; display: flex; flex-direction: column; gap: 10px; font-size: 13px; line-height: 1.45; letter-spacing: .01em; }
.hud-satir { display: flex; flex-direction: column; gap: 2px; }
.hud-kim { font-size: 10px; letter-spacing: .25em; color: #3fc6ee; }
.hud-Patron .hud-kim { color: #ffb84a; }
.hud-sistem { color: #5f8fa0; font-style: italic; font-size: 12px; }
.hud-bilgi { display: flex; justify-content: space-between; font-size: 12px; padding: 4px 0; border-bottom: 1px dashed rgba(63,198,238,.12); }
.hud-bilgi span { color: #5fa7bc; letter-spacing: .2em; font-size: 10px; } .hud-bilgi b { color: #bff6ff; font-weight: 600; }
.hud-secim { display: flex; gap: 6px; }
.hud-not { margin-top: 10px; font-size: 11px; color: #6c98a8; line-height: 1.4; letter-spacing: .01em; }
.hud-alt-bar { position: absolute; left: 50%; bottom: 20px; transform: translateX(-50%); width: min(760px, calc(100% - 32px));
  display: flex; gap: 8px; align-items: center; z-index: 2; }
.hud-giris { flex: 1; min-width: 0; background: rgba(5,25,35,.7); border: 1px solid rgba(63,198,238,.35); color: #dff9ff;
  padding: 10px 14px; outline: none; font-size: 14px; letter-spacing: .02em; }
.hud-giris:focus { border-color: #5ff0ff; box-shadow: 0 0 12px rgba(95,240,255,.25); }
.hud-dugme { display: inline-flex; align-items: center; gap: 6px; background: rgba(5,30,42,.6); color: #9feeff; cursor: pointer;
  border: 1px solid rgba(63,198,238,.35); padding: 8px 12px; font-size: 11px; letter-spacing: .2em; }
.hud-dugme:hover { border-color: #5ff0ff; color: #eaffff; box-shadow: 0 0 10px rgba(95,240,255,.25); }
.hud-secili { background: rgba(63,198,238,.22); color: #eaffff; border-color: #5ff0ff; }
.hud-yuvarlak { border-radius: 999px; padding: 10px; }
@media (max-width: 900px) { .hud-panel { display: none; } .hud-tuval { width: min(70vh, 88vw); height: min(70vh, 88vw); } }
`;
