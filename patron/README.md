# patron/ — Patron'un eklemeleri

Bu klasör OpenJarvis'e değil, Patron'a (Oğuz, RF tasarım mühendisi) özeldir. Üst projeden güncelleme alırken
(GitHub'da **Sync fork**) çakışmaz.

| Dosya | Ne |
|---|---|
| `kurulum.ps1` | Windows'a tek komutla kurulum (aşağıda) |
| `ekip/boss_*.toml` | RF ekibi: Müdür + 7 kişi, OpenJarvis ajan şablonu olarak (Boss reposundaki `ekip/` dosyalarından) |
| `araclar/rfcalc.py`, `araclar/s2p.py` | RF hesap ve .s2p analiz scriptleri (Boss reposundaki skill'lerden) |
| `kisayollar.ps1` | Masaüstüne "Jarvis" ve "Jarvis Arayuz" kısayolları |
| `INCELEME.md` | Jarvis'in artıları/eksileri, MYAi ile karşılaştırma, öneri |

## Kurulum (PowerShell, tek komut)
```powershell
irm https://raw.githubusercontent.com/oguzgunay48/Jarvis/main/patron/kurulum.ps1 | iex
```
Her şey `C:\OpenJarvis` altına kurulur. Bitince masaüstündeki **Jarvis** simgesiyle başlat.

## Kullanım
```powershell
uv run jarvis                                   # sohbet
uv run jarvis agents list                       # ekip
uv run jarvis ask --agent orchestrator "VSWR 1.5 ise return loss kaç?"
uv run jarvis doctor                            # durum
```
(`C:\OpenJarvis\src` klasöründe çalıştır.)
