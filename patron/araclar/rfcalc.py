#!/usr/bin/env python3
"""RF hesapları. Sadece Python standart kütüphanesi.

Komutlar:
  donustur  dBm/W, VSWR/RL/|Γ|, NF/Te dönüşümleri
  fspl      Serbest uzay yol kaybı
  link      Link budget (serbest uzay)
  kaskad    Kaskad kazanç, NF (Friis) ve IP3

Örnekler:
  python3 rfcalc.py donustur --dbm 10
  python3 rfcalc.py donustur --vswr 1.5
  python3 rfcalc.py donustur --nf 3
  python3 rfcalc.py fspl --f-mhz 2400 --d-km 1
  python3 rfcalc.py link --pt-dbm 30 --gt-dbi 10 --gr-dbi 3 --f-mhz 2400 --d-km 5 \
      --kayip-db 3 --nf-db 5 --bw-hz 1e6 --snr-db 10
  python3 rfcalc.py kaskad --kat "LNA:20:1.2:30" --kat "Filtre:-2:2" --kat "Mikser:-7:7:15"
"""
import argparse
import math
import sys

C = 299_792_458.0          # ışık hızı, m/s
T0 = 290.0                 # referans sıcaklık, K
KT0_DBM_HZ = 10 * math.log10(1.380649e-23 * T0 * 1e3)   # ≈ -173.98 dBm/Hz


def db10(x):
    return 10 * math.log10(x) if x > 0 else float("-inf")


def lin10(db):
    return 10 ** (db / 10)


def fmt(x, nd=3):
    if x is None:
        return "—"
    if math.isinf(x):
        return "∞" if x > 0 else "-∞"
    return f"{x:.{nd}f}"


def tablo(baslik, satirlar):
    print(f"| {' | '.join(baslik)} |")
    print(f"|{'|'.join('---' for _ in baslik)}|")
    for s in satirlar:
        print(f"| {' | '.join(s)} |")


# ---------------------------------------------------------------- donustur
def cmd_donustur(a):
    if a.dbm is not None or a.w is not None:
        p_w = a.w if a.w is not None else lin10(a.dbm - 30)
        if p_w <= 0:
            sys.exit("Hata: güç pozitif olmalı.")
        dbm = db10(p_w) + 30
        vrms = math.sqrt(p_w * a.z0)
        tablo(["Büyüklük", "Değer"], [
            ["Güç", f"{fmt(dbm)} dBm = {fmt(dbm - 30)} dBW"],
            ["Güç", f"{p_w:.6g} W = {p_w * 1e3:.6g} mW"],
            [f"Vrms ({a.z0:g} Ω)", f"{vrms:.6g} V"],
            [f"Vpp ({a.z0:g} Ω, sinüs)", f"{vrms * 2 * math.sqrt(2):.6g} V"],
        ])
        return

    if a.vswr is not None or a.rl is not None or a.gamma is not None:
        if a.vswr is not None:
            if a.vswr < 1:
                sys.exit("Hata: VSWR >= 1 olmalı.")
            g = (a.vswr - 1) / (a.vswr + 1)
        elif a.rl is not None:
            if a.rl < 0:
                sys.exit("Hata: return loss pozitif dB olarak girilir (ör. 15).")
            g = 10 ** (-a.rl / 20)
        else:
            g = a.gamma
        if not 0 <= g <= 1:
            sys.exit("Hata: |Γ| 0 ile 1 arasında olmalı.")
        vswr = float("inf") if g >= 1 else (1 + g) / (1 - g)
        rl = float("inf") if g == 0 else -20 * math.log10(g)
        ml = float("inf") if g >= 1 else -db10(1 - g * g)
        tablo(["Büyüklük", "Değer"], [
            ["Γ (genlik)", fmt(g, 4)],
            ["VSWR", fmt(vswr, 3)],
            ["Return loss", f"{fmt(rl, 2)} dB"],
            ["Uyumsuzluk kaybı", f"{fmt(ml, 3)} dB"],
            ["Yansıyan güç", f"%{fmt(g * g * 100, 2)}"],
        ])
        return

    if a.nf is not None or a.te is not None:
        if a.nf is not None:
            te = T0 * (lin10(a.nf) - 1)
            nf = a.nf
        else:
            te = a.te
            nf = db10(1 + te / T0)
        tablo(["Büyüklük", "Değer"], [
            ["NF", f"{fmt(nf, 3)} dB"],
            ["F (lineer)", fmt(lin10(nf), 4)],
            ["Te", f"{fmt(te, 1)} K (T0 = 290 K)"],
        ])
        return

    sys.exit("Hata: --dbm/--w, --vswr/--rl/--gamma veya --nf/--te verin.")


# ---------------------------------------------------------------- fspl
def fspl_db(f_hz, d_m):
    return 20 * math.log10(4 * math.pi * d_m * f_hz / C)


def cmd_fspl(a):
    f_hz, d_m = a.f_mhz * 1e6, a.d_km * 1e3
    if f_hz <= 0 or d_m <= 0:
        sys.exit("Hata: frekans ve mesafe pozitif olmalı.")
    lam = C / f_hz
    uzak_alan_not = "" if d_m > 2 * lam else " (UYARI: mesafe dalga boyuna göre çok kısa, uzak alan değil)"
    tablo(["Büyüklük", "Değer"], [
        ["Frekans", f"{a.f_mhz:g} MHz"],
        ["Mesafe", f"{a.d_km:g} km"],
        ["Dalga boyu", f"{lam * 100:.4g} cm"],
        ["FSPL", f"{fmt(fspl_db(f_hz, d_m), 2)} dB{uzak_alan_not}"],
    ])


# ---------------------------------------------------------------- link
def cmd_link(a):
    L = fspl_db(a.f_mhz * 1e6, a.d_km * 1e3)
    eirp = a.pt_dbm + a.gt_dbi
    pr = eirp + a.gr_dbi - L - a.kayip_db
    noise = KT0_DBM_HZ + db10(a.bw_hz) + a.nf_db
    snr = pr - noise
    satir = [
        ["Pt", f"{fmt(a.pt_dbm, 2)} dBm"],
        ["Gt", f"{fmt(a.gt_dbi, 2)} dBi"],
        ["EIRP", f"{fmt(eirp, 2)} dBm"],
        ["FSPL", f"-{fmt(L, 2)} dB ({a.f_mhz:g} MHz, {a.d_km:g} km)"],
        ["Ek kayıplar", f"-{fmt(a.kayip_db, 2)} dB"],
        ["Gr", f"{fmt(a.gr_dbi, 2)} dBi"],
        ["Alınan güç Pr", f"{fmt(pr, 2)} dBm"],
        ["Gürültü tabanı", f"{fmt(noise, 2)} dBm (kT0={fmt(KT0_DBM_HZ, 2)} dBm/Hz, BW={a.bw_hz:g} Hz, NF={a.nf_db:g} dB)"],
        ["SNR", f"{fmt(snr, 2)} dB"],
    ]
    if a.snr_db is not None:
        satir += [
            ["Duyarlılık", f"{fmt(noise + a.snr_db, 2)} dBm (gerekli SNR {a.snr_db:g} dB)"],
            ["Marj", f"{fmt(snr - a.snr_db, 2)} dB"],
        ]
    tablo(["Kalem", "Değer"], satir)
    print("\nNot: Serbest uzay modeli. Gerçek ortamda (engel, yansıma, sönümlenme) ek kayıp ve marj gerekir.")


# ---------------------------------------------------------------- kaskad
def parse_kat(s):
    p = s.split(":")
    if len(p) not in (3, 4):
        sys.exit(f"Hata: '{s}' -> biçim ad:G_dB:NF_dB[:OIP3_dBm] olmalı.")
    try:
        g, nf = float(p[1]), float(p[2])
        oip3 = float(p[3]) if len(p) == 4 and p[3] != "" else None
    except ValueError:
        sys.exit(f"Hata: '{s}' sayısal değer içermiyor.")
    if nf < 0:
        sys.exit(f"Hata: '{p[0]}' NF negatif olamaz.")
    return p[0], g, nf, oip3


def cmd_kaskad(a):
    katlar = [parse_kat(k) for k in a.kat]
    g_once = 1.0        # bu kattan önceki toplam lineer kazanç
    F_top = None
    inv_iip3 = 0.0      # 1/IIP3 toplamı (1/mW)
    ip3_var = False
    satirlar = []
    for i, (ad, g_db, nf_db, oip3) in enumerate(katlar):
        G, F = lin10(g_db), lin10(nf_db)
        F_top = F if i == 0 else F_top + (F - 1) / g_once
        if oip3 is not None:
            iip3_mw = lin10(oip3 - g_db)          # katın kendi IIP3'ü
            inv_iip3 += g_once / iip3_mw
            ip3_var = True
        g_once *= G
        top_g_db = db10(g_once)
        iip3_top = db10(1 / inv_iip3) if ip3_var else None
        oip3_top = iip3_top + top_g_db if iip3_top is not None else None
        satirlar.append([
            ad, fmt(g_db, 2), fmt(nf_db, 2), fmt(oip3, 1),
            fmt(top_g_db, 2), fmt(db10(F_top), 3), fmt(iip3_top, 2), fmt(oip3_top, 2),
        ])
    tablo(["Kat", "G (dB)", "NF (dB)", "OIP3 (dBm)",
           "Top. G (dB)", "Top. NF (dB)", "Top. IIP3 (dBm)", "Top. OIP3 (dBm)"], satirlar)
    print("\nNot: Friis (NF) ve IP3 için katlar arası uyumlu (Z0) bağlantı ve 290 K varsayılır. "
          "IP3 verilmeyen kat ideal doğrusal kabul edilir. Pasif katta NF = kayıp girilmeli.")


def main():
    ap = argparse.ArgumentParser(description="RF hesapları (standart kütüphane).")
    sub = ap.add_subparsers(dest="komut", required=True)

    d = sub.add_parser("donustur", help="dBm/W, VSWR/RL/Γ, NF/Te")
    d.add_argument("--dbm", type=float)
    d.add_argument("--w", type=float, help="güç, watt")
    d.add_argument("--z0", type=float, default=50.0, help="gerilim hesabı için empedans (vars. 50)")
    d.add_argument("--vswr", type=float)
    d.add_argument("--rl", type=float, help="return loss, pozitif dB")
    d.add_argument("--gamma", type=float, help="|Γ|")
    d.add_argument("--nf", type=float, help="gürültü figürü, dB")
    d.add_argument("--te", type=float, help="eşdeğer gürültü sıcaklığı, K")
    d.set_defaults(fn=cmd_donustur)

    f = sub.add_parser("fspl", help="serbest uzay yol kaybı")
    f.add_argument("--f-mhz", type=float, required=True)
    f.add_argument("--d-km", type=float, required=True)
    f.set_defaults(fn=cmd_fspl)

    l = sub.add_parser("link", help="link budget (serbest uzay)")
    l.add_argument("--pt-dbm", type=float, required=True)
    l.add_argument("--gt-dbi", type=float, default=0.0)
    l.add_argument("--gr-dbi", type=float, default=0.0)
    l.add_argument("--f-mhz", type=float, required=True)
    l.add_argument("--d-km", type=float, required=True)
    l.add_argument("--kayip-db", type=float, default=0.0, help="kablo, konnektör, gövde vb. toplam ek kayıp")
    l.add_argument("--nf-db", type=float, required=True, help="alıcı NF")
    l.add_argument("--bw-hz", type=float, required=True, help="gürültü bant genişliği")
    l.add_argument("--snr-db", type=float, help="gerekli SNR (marj için)")
    l.set_defaults(fn=cmd_link)

    k = sub.add_parser("kaskad", help="kaskad G, NF, IP3")
    k.add_argument("--kat", action="append", required=True,
                   help='"ad:G_dB:NF_dB[:OIP3_dBm]" (sırayla, girişten çıkışa)')
    k.set_defaults(fn=cmd_kaskad)

    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
