# Store listing

The texts and answers for addons.mozilla.org and the Chrome Web Store.
The pictures lie beside this file; Chrome takes a set per language, Firefox the English one.

| Field | Value |
| --- | --- |
| Name | Sikio |
| Category | Firefox: Photos, Music & Videos. Chrome: Entertainment |
| Homepage | https://sikio.someonewho.codes/ |
| Support | https://github.com/oliverandrich/sikio-extension/issues |
| Privacy policy | https://sikio.someonewho.codes/privacy/ |
| License | AGPL-3.0-or-later |

## Summary

Firefox takes up to 250 characters. Chrome shows the manifest's `description` instead.

**English:** Subscribe to the podcast or channel of the page you are on, or add its episode or video to your inbox or queue. For Sikio, the self-hosted library for podcasts and video.

**German:** Abonniere den Podcast oder Kanal der Seite, auf der du gerade bist, oder lege ihre Folge oder ihr Video in deine Inbox oder Queue. Für Sikio, die selbst gehostete Bibliothek für Podcasts und Videos.

## Description

### English

Sikio is a library for podcasts and video that you run on your own server. This extension connects your browser to it.

You need a running Sikio, version 0.17 or later, and an account there. How to install one: https://sikio.someonewho.codes/

What it does

- Shows in the toolbar whether the open page has something to add: grey for nothing, in colour for something, with a check for what you already have.
- Subscribes to the page's podcast or channel.
- Adds the page's episode or video to your inbox or queue, without a subscription.

Where it works

- Websites that link a podcast's feed
- YouTube channels, videos, Shorts and live streams
- PeerTube videos, and channels that link their feed
- Shows and episodes on Apple Podcasts
- DjangoTV, and PyVideo's videos from YouTube
- Conferences and talks on media.ccc.de

What happens to your data

The extension sends what it finds only to the Sikio you connect. The addresses of a podcast's or channel's feeds and of episode and video pages go there when you open such a page. The address of a podcast's or channel's page goes there when you open the popup on it, or at once if you turn on the lookup in the background. Pages without anything to add are never sent. There is no tracking and no advertising, and the developer receives no data.

The extension is free software under the AGPL. Its source is at https://github.com/oliverandrich/sikio-extension

### German

Sikio ist eine Bibliothek für Podcasts und Videos, die du auf deinem eigenen Server betreibst. Diese Erweiterung verbindet deinen Browser damit.

Du brauchst ein laufendes Sikio ab Version 0.17 und ein Konto darin. So installierst du eins: https://sikio.someonewho.codes/

Was sie macht

- Zeigt in der Symbolleiste, ob die offene Seite etwas zum Hinzufügen hat: grau für nichts, farbig für etwas, mit Haken für das, was du schon hast.
- Abonniert den Podcast oder Kanal der Seite.
- Legt die Folge oder das Video der Seite in deine Inbox oder Queue, auch ohne Abo.

Wo sie funktioniert

- Websites, die den Feed eines Podcasts verlinken
- Kanäle, Videos, Shorts und Livestreams auf YouTube
- PeerTube-Videos und Kanäle, die ihren Feed verlinken
- Sendungen und Folgen bei Apple Podcasts
- DjangoTV und die YouTube-Videos von PyVideo
- Konferenzen und Vorträge auf media.ccc.de

Was mit deinen Daten passiert

Was die Erweiterung findet, schickt sie nur an das Sikio, das du verbindest. Dorthin gehen die Feed-Adressen eines Podcasts oder Kanals und die Adressen der Seiten von Folgen und Videos, sobald du eine solche Seite öffnest. Die Adresse der Seite eines Podcasts oder Kanals geht dorthin, wenn du darauf das Popup öffnest, oder sofort, wenn du das Nachschlagen im Hintergrund einschaltest. Seiten ohne etwas zum Hinzufügen werden nie gesendet. Es gibt kein Tracking und keine Werbung, und der Entwickler bekommt keine Daten.

Die Erweiterung ist freie Software unter der AGPL. Der Quellcode liegt auf https://github.com/oliverandrich/sikio-extension

## Chrome: privacy practices

**Single purpose:** Adds the podcast, channel, episode or video of the open page to the user's own Sikio server.

**Host permissions:** A podcast can be on any website, and each user runs Sikio at an address of their own, so no fixed list of hosts covers them. On an opened page, the extension reads the page's address and its link elements, to find a podcast feed. It fetches a linked feed without cookies, to tell a podcast from a news feed. It sends its findings only to the server the user connected. Without a connected server, it reads no page.

**storage:** Keeps the address of the user's Sikio, its access token and the options.

**Remote code:** No. All code is in the package.

**Data usage:** Web history, since addresses of pages with something to add go to the user's own server. Authentication information, since the access token for that server is stored and sent to it. Nothing is sold, used for another purpose or used for creditworthiness.

## Firefox: source code

`mise run zip` writes the sources archive beside the extension. Its README names the build.
The manifest declares `browsingActivity`, which Firefox shows for consent at install.

## Notes for the reviewers

The codes go into the store's form only, never into this file.
Each code signs in once, so give several and create new ones for the next review.

> The extension needs a Sikio server. This one is for reviews:
>
> Address: ADDRESS
> Recovery codes, each valid for one sign-in: CODES
>
> 1. Open the extension's options, enter the address and press Connect. Firefox asks for access to it.
> 2. In the new tab, choose "Sign in", then "Sign in with a recovery code", and enter one of the codes. No passkey is needed.
> 3. Press "Connect". The tab closes, and the options show the server.
> 4. Open a video on youtube.com or a talk on media.ccc.de. The toolbar button turns to colour.
> 5. Press it and choose "Queue". The button then shows a check.
>
> The source is at https://github.com/oliverandrich/sikio-extension, the server's at https://github.com/oliverandrich/sikio. To build: `mise trust`, `mise install`, `mise run zip`.
