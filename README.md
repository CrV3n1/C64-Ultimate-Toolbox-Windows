# C64 Ultimate Toolbox for Windows

**English** | [Srpski](README.sr.md)

Unofficial Windows version of [C64 Ultimate Toolbox v2.1](https://github.com/amiantos/c64-ultimate-toolbox) (author: amiantos, license MPL 2.0). See and control your C64 Ultimate from your PC.

![Main window with the C64 picture, files, memory browser and monitor](docs/main-window.png)

## Features

- Live video and audio from the C64, with 8 CRT presets and your own
- File manager, disk mounting and new disk images
- BASIC editor that runs programs on the C64
- Memory browser and monitor
- Device settings, reset, reboot and power off
- Keyboard, joystick or gamepad, and mouse control
- Screenshots and MP4 recording

| CRT settings | BASIC editor |
| --- | --- |
| ![CRT settings with the P3 Amber preset](docs/crt-settings.png) | ![BASIC editor](docs/basic-editor.png) |

The pictures were taken with the simulated device from `app/test`, which shows a test pattern.

## Getting started

The programs are on GitHub under **Releases**, and in the `dist` folder after a build:

- `C64-Ultimate-Toolbox-Portable-2.1.0.exe` runs without installation.
- `C64-Ultimate-Toolbox-Setup-2.1.0.exe` is the installer.

The programs are not digitally signed, so Windows SmartScreen may show a warning (More info → Run anyway).
If Windows Firewall asks, allow access on your private network: picture and sound arrive over UDP ports 11000 and 11001.

If there is no picture (`No picture is arriving`), add a firewall rule. Run PowerShell as administrator:

```powershell
New-NetFirewallRule -DisplayName C64-Ultimate-Toolbox -Direction Inbound -Action Allow -Protocol UDP -LocalPort 11000-11041 -RemoteAddress LocalSubnet -Profile Private
```

## Setting up the C64 Ultimate

1. Connect the device with an Ethernet cable and turn its Wi-Fi off (streaming does not work over Wi-Fi).
2. In the Ultimate menu, under Network Services, turn on **FTP File Service** and **Web Remote Control Service**.
3. Start the program and choose the device from the list, or enter its IP address.

Joystick control needs firmware 1.2 or later, and mouse control needs 1.2.1 or later.

## Shortcuts

| Key | Action |
| --- | --- |
| F11 or double-click the picture | Full screen |
| Ctrl+Shift+S / Ctrl+Shift+R | Screenshot / recording |
| Ctrl+Shift+M, Ctrl+↑, Ctrl+↓ | Mute, louder, quieter |
| Ctrl+Alt | Release the mouse |
| Ctrl+N | New window (another device) |
| Ctrl+Enter in the BASIC editor | Run the program on the C64 |
| Esc / Page Up | RUN/STOP / RESTORE |

Screenshots are saved in `Pictures\C64 Ultimate Toolbox` and recordings in `Videos\C64 Ultimate Toolbox`.

## Source code

`app` is the Windows version (Electron). The original macOS source is at [github.com/amiantos/c64-ultimate-toolbox](https://github.com/amiantos/c64-ultimate-toolbox).
In the `app` folder: `npm install`, then `npm start`, `npm test` or `npm run dist`.

## License

[Mozilla Public License 2.0](LICENSE), the same as the original.

---

**Windows version: CrV3n1**  
Modeled on the original [C64 Ultimate Toolbox](https://github.com/amiantos/c64-ultimate-toolbox) for macOS by amiantos.
