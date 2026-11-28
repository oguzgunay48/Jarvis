# Jarvis (OpenJarvis) — Patron için inceleme

*Hazırlayan: Müdür · 2026-11-28 · Kaynak: bu repo (fork: oguzgunay48/Jarvis ← open-jarvis/OpenJarvis, Apache-2.0)*
*Windows'ta denenmedi; aşağıdakiler kodu ve dokümanları okuyarak çıkarıldı.*

## Ne bu?
Stanford'un (Hazy Research / Scaling Intelligence Lab) geliştirdiği, **yerel modelle (bilgisayarda çalışan) kişisel yapay zekâ**
çerçevesi. Varsayılan beyin Ollama ile bilgisayarında çalışan açık model (qwen3.5); bulut sadece "gerçekten gerekince".
Bizim Boss ekip yapısı zaten bunun ajan tiplerine göre kurulmuştu (Orchestrator, DeepResearch, ReAct, MonitorOperative,
Operative, OpenHands).

## Neler yapabiliyor
| Özellik | Not |
|---|---|
| 8 hazır ajan tipi | orchestrator, deep_research, native_react, native_openhands (kod yazıp çalıştırır), monitor_operative, operative, morning_digest, simple |
| Araçlar | web araması (DuckDuckGo anahtarsız), dosya okuma/yazma, kabuk komutu, kod yorumlayıcı, PDF, hafıza, **tarayıcı kontrolü** (browser_navigate/click/type) |
| Ajanlar arası iş | agent_spawn / agent_send ile bir ajan diğerine iş verebilir (Müdür → uzman) |
| Hafıza | Yerel SQLite; oturumlar arası hatırlar |
| Ses | `jarvis chat --voice` (konuşarak yazma), sabah bülteni sesli |
| Arayüz | Komut satırı (`jarvis`), tarayıcı arayüzü (`jarvis gui`, Node.js 22 gerekir), masaüstü uygulaması (sürümler sayfası) |
| Gizlilik | Varsayılan yerel. Kullanım istatistiği sadece onay verirsen gider, sohbet içeriği hiç gitmez (docs/telemetry.md) |

## Senin için artılar
- Gizlilik: model bilgisayarında çalışır; sorular internete gitmez (web araması hariç).
- Ücretsiz ve kotasız: Claude Pro limitinden düşmez.
- Ekip yapımız birebir uyuyor; bu repoya ekibi şablon olarak ekledim (`patron/ekip/`).
- Açık kaynak ve senin reponda: istediğimiz gibi değiştirebiliriz.

## Senin için eksiler (dürüst)
1. **Zekâ farkı:** Bilgisayarda çalışan küçük modeller (2B–9B) Türkçede ve RF gibi uzmanlık konularında Claude'un çok gerisinde.
   Başlangıç modeli qwen3.5:2b; daha iyisi qwen3.5:9b (~6 GB) ama ekran kartı yoksa yavaş. RF hesaplarını yine de
   `rfcalc.py` ile araçla yaptırıyoruz, o kısım doğru çıkar; yorum ve anlatım kalitesi düşük olabilir.
2. **Windows kurulumu ağır:** Zorunlu Rust eklentisi için Visual Studio C++ derleme araçları (birkaç GB) gerekiyor.
   Projenin kendi dokümanı Windows'ta WSL2'yi daha sorunsuz yol olarak öneriyor.
3. **Claude ile kullanmak:** Bulut motoru Claude'u **API anahtarıyla** (ayrı ücretli) kullanıyor; Pro aboneliğin bunu karşılamaz.
   `claude_code` adlı ajan Claude Agent SDK ile çalışıyor; Pro girişinle kullanılıp kullanılamayacağı **doğrulanmalı**.
4. **Türkçe kullanıcı yolu:** `C:\Users\oğuz` sorunu burada da çıkabilir; kurulum betiği her şeyi `C:\OpenJarvis`'e koyuyor.

## MYAi ile karşılaştırma
| | MYAi (Boss/sesli) | Jarvis |
|---|---|---|
| Beyin | Claude (Pro, çok güçlü) | Yerel model (gizli, ücretsiz, daha zayıf) |
| Ses | Uyanma kelimesi, Türkçe ses, söz kesme | `--voice` ile konuşarak yazma; Türkçe ses yok |
| Bilgisayar kontrolü | İzin listesi + Chrome eklentisi | Tarayıcı, kabuk, dosya araçları |
| RF ekibi | Var | Eklendi (bu fork, `patron/ekip`) |
| Kurulum | Hazır, çalışıyor | Ağır (derleme araçları) |

## Önerim
Jarvis'i **gizli ve ücretsiz ikinci beyin** olarak dene: internete gitmesini istemediğin notlar, uzun çalışan izleme
işleri (Seyit/Burak tipi), kotayı bitirmeden deneme. Kalite gerektiren RF anlatımı ve tasarım için Claude'lu Boss/MYAi'de kal.
İleride iki dünyayı birleştirebiliriz: MYAi'nin sesi ve kontrolü + Jarvis'in yerel modeli (gizli işler için).
