# C64 Ultimate Toolbox za Windows

[English](README.md) | **Srpski**

Nezvanična Windows verzija programa [C64 Ultimate Toolbox v2.1](https://github.com/amiantos/c64-ultimate-toolbox) (autor: amiantos, licenca MPL 2.0).

![Glavni prozor sa slikom sa C64, fajlovima, memorijom i monitorom](docs/main-window.png)

## Mogućnosti

- Slika i zvuk sa C64 uživo, sa 8 CRT izgleda i sopstvenim izgledima
- Fajl menadžer, montiranje i pravljenje disk slika
- BASIC editor koji pokreće programe na C64
- Pregled memorije i monitor
- Podešavanja uređaja, reset, restart i gašenje
- Upravljanje tastaturom, džojstikom ili gejmpadom i mišem
- Slike ekrana i snimanje u MP4

| CRT podešavanja | BASIC editor |
| --- | --- |
| ![CRT podešavanja sa izgledom P3 Amber](docs/crt-settings.png) | ![BASIC editor](docs/basic-editor.png) |

Slike su napravljene sa simuliranim uređajem iz `app/test`, koji prikazuje probnu sliku.

## Pokretanje

Programi su na GitHub-u pod **Releases**, a posle gradnje i u folderu `dist`:

- `C64-Ultimate-Toolbox-Portable-2.1.0.exe` radi bez instalacije.
- `C64-Ultimate-Toolbox-Setup-2.1.0.exe` je instalacija.

Programi nisu digitalno potpisani, pa Windows SmartScreen može da prikaže upozorenje (More info → Run anyway).
Kad Windows Firewall pita, dozvolite pristup na privatnoj mreži: slika i zvuk stižu preko UDP portova 11000 i 11001.

Ako slike nema (`No picture is arriving`), dodajte pravilo u firewall. Pokrenite PowerShell kao administrator:

```powershell
New-NetFirewallRule -DisplayName C64-Ultimate-Toolbox -Direction Inbound -Action Allow -Protocol UDP -LocalPort 11000-11041 -RemoteAddress LocalSubnet -Profile Private
```

## Podešavanje na C64 Ultimate

1. Povežite uređaj Ethernet kablom i isključite mu Wi-Fi (strim ne radi preko Wi-Fi mreže).
2. U Ultimate meniju, Network Services: uključite **FTP File Service** i **Web Remote Control Service**.
3. Pokrenite program i izaberite uređaj sa liste ili unesite IP adresu.

Džojstik traži firmver 1.2 ili noviji, a miš 1.2.1 ili noviji.

## Prečice

| Taster | Radnja |
| --- | --- |
| F11 ili dupli klik na sliku | Ceo ekran |
| Ctrl+Shift+S / Ctrl+Shift+R | Slika ekrana / snimanje |
| Ctrl+Shift+M, Ctrl+↑, Ctrl+↓ | Bez zvuka, glasnije, tiše |
| Ctrl+Alt | Oslobađa miša |
| Ctrl+N | Nov prozor (još jedan uređaj) |
| Ctrl+Enter u BASIC editoru | Pokreće program na C64 |
| Esc / Page Up | RUN/STOP / RESTORE |

Slike se čuvaju u `Pictures\C64 Ultimate Toolbox`, a snimci u `Videos\C64 Ultimate Toolbox`.

## Izvorni kod

`app` je Windows verzija (Electron). Izvorni macOS kod je na [github.com/amiantos/c64-ultimate-toolbox](https://github.com/amiantos/c64-ultimate-toolbox).
U folderu `app`: `npm install`, zatim `npm start`, `npm test` ili `npm run dist`.

## Licenca

[Mozilla Public License 2.0](LICENSE), ista kao za original.

---

**Windows verzija: CrV3n1**  
Urađeno po uzoru na originalni [C64 Ultimate Toolbox](https://github.com/amiantos/c64-ultimate-toolbox) za macOS, autor: amiantos.
