#!/usr/bin/env python3
"""Touchstone 1.x (.s1p / .s2p) analizi. Sadece Python standart kütüphanesi.

Kullanım:
  python3 s2p.py dosya.s2p
  python3 s2p.py dosya.s2p --fmin 2.0 --fmax 2.5      (GHz)
  python3 s2p.py dosya.s2p --nokta 21 --csv sonuc.csv

Hesaplananlar:
  1 port : |S11| dB, VSWR, Zin
  2 port : |Sij| dB, VSWR giriş/çıkış, Zin, K, |Δ|, μ, μ', MAG/MSG, S21 grup gecikmesi,
           dosyada varsa gürültü parametreleri (NFmin)
"""
import argparse
import cmath
import csv
import math
import os
import sys

BIRIM = {"hz": 1.0, "khz": 1e3, "mhz": 1e6, "ghz": 1e9}
INF = float("inf")


# ---------------------------------------------------------------- okuma
def karmasik(a, b, bicim):
    if bicim == "ri":
        return complex(a, b)
    if bicim == "ma":
        return cmath.rect(a, math.radians(b))
    return cmath.rect(10 ** (a / 20), math.radians(b))      # db


def oku(yol):
    uzanti = os.path.splitext(yol)[1].lower()
    if uzanti not in (".s1p", ".s2p"):
        sys.exit("Hata: sadece .s1p ve .s2p destekleniyor.")
    np_ = 1 if uzanti == ".s1p" else 2
    funit, bicim, z0, tip, secenek_okundu = 1e9, "ma", 50.0, "s", False
    n_deger = 1 + 2 * np_ * np_
    veri, gurultu, tampon = [], [], []
    gurultu_modu = False

    with open(yol, encoding="utf-8", errors="replace") as fh:
        for no, satir in enumerate(fh, 1):
            satir = satir.split("!", 1)[0].strip()
            if not satir:
                continue
            if satir.startswith("["):
                sys.exit("Hata: Touchstone 2.0 anahtar kelimeleri bulundu; bu script sadece 1.x okur.")
            if satir.startswith("#"):
                if secenek_okundu:
                    continue                              # standarda göre sadece ilk satır geçerli
                secenek_okundu = True
                p = satir[1:].lower().split()
                i = 0
                while i < len(p):
                    if p[i] in BIRIM:
                        funit = BIRIM[p[i]]
                    elif p[i] in ("s", "y", "z", "h", "g"):
                        tip = p[i]
                    elif p[i] in ("ma", "db", "ri"):
                        bicim = p[i]
                    elif p[i] == "r" and i + 1 < len(p):
                        z0 = float(p[i + 1])
                        i += 1
                    else:
                        sys.exit(f"Hata: satır {no}: bilinmeyen seçenek '{p[i]}'.")
                    i += 1
                continue
            try:
                sayilar = [float(x) for x in satir.split()]
            except ValueError:
                sys.exit(f"Hata: satır {no} sayı değil: {satir!r}")

            # 2-port gürültü bölümü: yeni kayıt başında 5 sayı ve frekans geriye gidiyorsa
            if (np_ == 2 and not tampon and veri and len(sayilar) == 5
                    and sayilar[0] * funit <= veri[-1][0]):
                gurultu_modu = True
            if gurultu_modu:
                if len(sayilar) != 5:
                    sys.exit(f"Hata: satır {no}: gürültü satırı 5 değer içermeli.")
                f, nfmin, gm, ga, rn = sayilar
                gurultu.append((f * funit, nfmin, gm, ga, rn * z0))
                continue

            tampon.extend(sayilar)
            while len(tampon) >= n_deger:
                k, tampon = tampon[:n_deger], tampon[n_deger:]
                s = [karmasik(k[1 + 2 * i], k[2 + 2 * i], bicim) for i in range(np_ * np_)]
                if np_ == 1:
                    veri.append((k[0] * funit, {"11": s[0]}))
                else:   # Touchstone 1.x 2-port sırası: S11 S21 S12 S22
                    veri.append((k[0] * funit, {"11": s[0], "21": s[1], "12": s[2], "22": s[3]}))

    if tip != "s":
        sys.exit(f"Hata: parametre tipi '{tip.upper()}', sadece S destekleniyor.")
    if tampon:
        sys.exit("Hata: dosya sonunda eksik veri var (sayı adedi port sayısıyla uyuşmuyor).")
    if not veri:
        sys.exit("Hata: veri bulunamadı.")
    return np_, z0, veri, gurultu


# ---------------------------------------------------------------- hesap
def db20(x):
    return 20 * math.log10(abs(x)) if abs(x) > 0 else -INF


def vswr(g):
    g = abs(g)
    return INF if g >= 1 else (1 + g) / (1 - g)


def zin(g, z0):
    return INF if abs(1 - g) < 1e-12 else z0 * (1 + g) / (1 - g)


def metrik(f, s, z0, np_):
    m = {"f": f, "S11": db20(s["11"]), "VSWR1": vswr(s["11"]), "Zin": zin(s["11"], z0)}
    if np_ == 1:
        return m
    s11, s21, s12, s22 = s["11"], s["21"], s["12"], s["22"]
    d = s11 * s22 - s12 * s21
    p = abs(s12 * s21)
    if p > 0:
        K = (1 - abs(s11) ** 2 - abs(s22) ** 2 + abs(d) ** 2) / (2 * p)
    else:
        K = INF
    mu = (1 - abs(s11) ** 2) / (abs(s22 - d * s11.conjugate()) + p)
    mu2 = (1 - abs(s22) ** 2) / (abs(s11 - d * s22.conjugate()) + p)
    if abs(s12) == 0:
        g_tur, g_db = "—", None
    elif K > 1:
        g_tur, g_db = "MAG", 10 * math.log10(abs(s21) / abs(s12) * (K - math.sqrt(K * K - 1)))
    else:
        g_tur, g_db = "MSG", 10 * math.log10(abs(s21) / abs(s12))
    m.update({"S21": db20(s21), "S12": db20(s12), "S22": db20(s22), "VSWR2": vswr(s22),
              "K": K, "Delta": abs(d), "mu": mu, "mu2": mu2, "Gtur": g_tur, "Gmax": g_db,
              "faz21": cmath.phase(s21)})
    return m


def grup_gecikmesi(ms):
    """S21 fazından -dφ/dω (merkezi fark, faz açılarak)."""
    if len(ms) < 2:
        for m in ms:
            m["gd_ns"] = None
        return
    faz, onceki, ofset = [], None, 0.0
    for m in ms:
        ph = m["faz21"]
        if onceki is not None:
            fark = ph - onceki
            if fark > math.pi:
                ofset -= 2 * math.pi
            elif fark < -math.pi:
                ofset += 2 * math.pi
        onceki = ph
        faz.append(ph + ofset)
    n = len(ms)
    for i in range(n):
        a, b = max(i - 1, 0), min(i + 1, n - 1)
        df = ms[b]["f"] - ms[a]["f"]
        ms[i]["gd_ns"] = -(faz[b] - faz[a]) / (2 * math.pi * df) * 1e9 if df > 0 else None


# ---------------------------------------------------------------- çıktı
def s(x, nd=2):
    if x is None:
        return "—"
    if isinstance(x, complex):
        if math.isinf(abs(x)):
            return "∞"
        return f"{x.real:.1f}{'+' if x.imag >= 0 else '-'}j{abs(x.imag):.1f}"
    if math.isinf(x):
        return "∞" if x > 0 else "-∞"
    if abs(x) < 0.5 * 10 ** -nd:
        x = 0.0                                   # "-0.000" görünmesin
    return f"{x:.{nd}f}"


def main():
    ap = argparse.ArgumentParser(description="Touchstone 1.x (.s1p/.s2p) analizi")
    ap.add_argument("dosya")
    ap.add_argument("--fmin", type=float, help="GHz")
    ap.add_argument("--fmax", type=float, help="GHz")
    ap.add_argument("--nokta", type=int, default=11, help="tabloda gösterilecek nokta sayısı (vars. 11)")
    ap.add_argument("--csv", help="tüm noktaları bu CSV dosyasına yaz")
    a = ap.parse_args()

    np_, z0, veri, gurultu = oku(a.dosya)
    tum = [metrik(f, sp, z0, np_) for f, sp in veri]
    if np_ == 2:
        grup_gecikmesi(tum)

    fmin = a.fmin * 1e9 if a.fmin is not None else -INF
    fmax = a.fmax * 1e9 if a.fmax is not None else INF
    ms = [m for m in tum if fmin <= m["f"] <= fmax]
    if not ms:
        sys.exit("Hata: seçilen aralıkta nokta yok.")

    olcek, birim = (1e9, "GHz") if max(m["f"] for m in tum) >= 1e9 else (1e6, "MHz")
    print(f"**Dosya:** {os.path.basename(a.dosya)} | {np_} port | Z0 = {z0:g} Ω | "
          f"{len(tum)} nokta, {s(tum[0]['f'] / olcek, 4)}–{s(tum[-1]['f'] / olcek, 4)} {birim}")
    if len(ms) != len(tum):
        print(f"**Analiz aralığı:** {s(ms[0]['f'] / olcek, 4)}–{s(ms[-1]['f'] / olcek, 4)} {birim} ({len(ms)} nokta)")
    print()

    n = min(max(a.nokta, 2), len(ms))
    idx = sorted({round(i * (len(ms) - 1) / (n - 1)) for i in range(n)}) if n > 1 else [0]
    if np_ == 1:
        print(f"| f ({birim}) | S11 (dB) | VSWR | Zin (Ω) |")
        print("|---|---|---|---|")
        for i in idx:
            m = ms[i]
            print(f"| {s(m['f'] / olcek, 4)} | {s(m['S11'])} | {s(m['VSWR1'])} | {s(m['Zin'])} |")
    else:
        print(f"| f ({birim}) | S11 (dB) | S21 (dB) | S12 (dB) | S22 (dB) | K | μ | MAG/MSG (dB) |")
        print("|---|---|---|---|---|---|---|---|")
        for i in idx:
            m = ms[i]
            print(f"| {s(m['f'] / olcek, 4)} | {s(m['S11'])} | {s(m['S21'])} | {s(m['S12'])} | "
                  f"{s(m['S22'])} | {s(m['K'], 3)} | {s(m['mu'], 3)} | {s(m['Gmax'])} {m['Gtur']} |")

    # özet
    def en(anahtar, fn):
        m = fn(ms, key=lambda x: x[anahtar])
        return m[anahtar], m["f"] / olcek

    print("\n**Özet (analiz aralığı):**")
    v, f = en("S11", max)
    print(f"- En kötü S11: {s(v)} dB @ {s(f, 4)} {birim} (VSWR {s(vswr(10 ** (v / 20)))})")
    if np_ == 1:
        v, f = en("S11", min)
        print(f"- En iyi S11 (rezonans civarı): {s(v)} dB @ {s(f, 4)} {birim}")
    else:
        v, f = en("S22", max)
        print(f"- En kötü S22: {s(v)} dB @ {s(f, 4)} {birim}")
        lo, flo = en("S21", min)
        hi, fhi = en("S21", max)
        print(f"- S21: {s(lo)} … {s(hi)} dB (dalgalanma {s(hi - lo)} dB)")
        v, f = en("S12", max)
        print(f"- En kötü izolasyon S12: {s(v)} dB @ {s(f, 4)} {birim}")
        gd = [m["gd_ns"] for m in ms if m["gd_ns"] is not None]
        if gd:
            print(f"- S21 grup gecikmesi: {s(min(gd), 3)} … {s(max(gd), 3)} ns")
        kotu = [m for m in ms if m["mu"] <= 1]
        kmin, fk = en("K", min)
        mmin, fm = en("mu", min)
        print(f"- En düşük K: {s(kmin, 3)} @ {s(fk, 4)} {birim} | en düşük μ: {s(mmin, 3)} @ {s(fm, 4)} {birim}")
        if kotu:
            print(f"- **Kararlılık: POTANSİYEL KARARSIZ** — {len(kotu)} noktada μ ≤ 1 "
                  f"(ilk: {s(kotu[0]['f'] / olcek, 4)} {birim}). Kararlılık çemberlerine bakılmalı.")
        else:
            print("- **Kararlılık: aralıktaki tüm noktalarda koşulsuz kararlı** (μ > 1).")
        print("- Not: Kararlılık sadece dosyadaki frekanslar için geçerli; cihazın kazancı olan "
              "bant dışı frekanslar da kontrol edilmeli.")
        if gurultu:
            nf = [g[1] for g in gurultu]
            print(f"- Gürültü verisi: {len(gurultu)} nokta, NFmin {s(min(nf))} … {s(max(nf))} dB")

    if a.csv:
        alanlar = ["f_Hz", "S11_dB", "VSWR_in", "Zin_re", "Zin_im"]
        if np_ == 2:
            alanlar += ["S21_dB", "S12_dB", "S22_dB", "VSWR_out", "K", "Delta", "mu", "mu_prime",
                        "Gmax_dB", "Gmax_tur", "GD_ns"]
        with open(a.csv, "w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            w.writerow(alanlar)
            for m in tum:
                z = m["Zin"]
                zr, zi = (z.real, z.imag) if isinstance(z, complex) else (INF, 0.0)
                satir = [m["f"], m["S11"], m["VSWR1"], zr, zi]
                if np_ == 2:
                    satir += [m["S21"], m["S12"], m["S22"], m["VSWR2"], m["K"], m["Delta"], m["mu"],
                              m["mu2"], m["Gmax"], m["Gtur"], m["gd_ns"]]
                w.writerow(satir)
        print(f"\nCSV yazıldı: {a.csv} ({len(tum)} nokta)")


if __name__ == "__main__":
    main()
