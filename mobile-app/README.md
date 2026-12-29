# Sikhar Driver – mobile app

React Native (Expo) app for Sikhar Fleet drivers, for Android and iPhone. It uses the same backend, accounts and data as the driver portal on the website.

## Run it on your phone

1. Install **Expo Go** from the Play Store or App Store.
2. In this folder:

   ```bash
   npm install
   npm start
   ```

   In Windows PowerShell use `npm.cmd` if `npm` is blocked.
3. Scan the QR code with Expo Go (Android) or the Camera app (iPhone). Phone and computer must be on the same Wi-Fi.

### Expo Go says "Something went wrong"

If the terminal shows no `Android Bundled` line when you scan, the phone cannot reach the computer. Check that both use the same router, then that Windows Firewall lets the phone in. To allow it, open PowerShell **as administrator** and run:

```powershell
Disable-NetFirewallRule -DisplayName "Node.js JavaScript Runtime"
New-NetFirewallRule -DisplayName "Expo dev server" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8081 -RemoteAddress LocalSubnet
```

The first line switches off the rule that blocks Node.js. The second opens only port 8081, and only to devices on your own network.

## Backend address

The app talks to `https://sikharfleet.com`, so **everything you do in it changes live data**.

To use a backend on your computer, create `mobile-app/.env.local` with your computer's Wi-Fi address and restart with `npx expo start --clear`:

```env
EXPO_PUBLIC_API_URL=http://192.168.1.10:5000
```

The backend on your computer still uses the database set in the main `.env`. Point that at a test database first.

## Build an APK

Needs a free account on [expo.dev](https://expo.dev). The build runs on Expo's servers.

```bash
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile preview
```

Use `--profile production` for the Play Store file. The app id is `com.sikharfleet.driver` in `app.json`; it cannot be changed after the first store release.

## Folders

| Path | Content |
|---|---|
| `src/screens` | One file per page |
| `src/components/ui.js` | Shared buttons, cards, inputs |
| `src/services/api.js` | All backend calls |
| `src/context` | Signed-in driver, language |
| `src/utils/translations.js` | English and Hindi text shared with the website |
| `src/config.js` | Backend address and hub phone number |
