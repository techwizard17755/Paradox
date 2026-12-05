# Paradox

Paradox is a browser-based live quiz app. Hosts create and run quizzes; players join from their own devices with a six-digit PIN and a nickname.

## Run locally

Install the .NET 10 SDK and Node.js 22, then build the local 3D renderer and start the app:

```powershell
npm.cmd ci
npm.cmd run build:table-games-3d
dotnet run --project Server\Paradox.Server.csproj
```

Open the local address printed by the server, usually `http://localhost:10000`.

## Play

1. Select **Create**, add a quiz title and questions, then choose **Host game**. Use **Save to My Games** to keep a quiz in this browser for later.
2. Share the six-digit PIN with players.
3. Players enter the PIN and choose a nickname.
4. Start the quiz, review answers and scores, then advance through the questions.
5. Scroll down on the home page to host Chess or Dreidel rooms. The host plays too; share the room PIN for others to join.

Questions support multiple choice, surveys, and typed answers. Typed answers can use Rarest Answer Wins scoring, with custom points assigned to accepted answers. Player scores use speed-based points by default.
Chess supports exactly two players, legal moves, castling, en passant, promotion, checkmate, and common draws. Dreidel supports up to 12 players and the standard Nun, Gimel, Hey, and Shin pot rules.

Hosts can remove players from the game. Players are removed when they leave, or after a short reconnect grace period if they close their tab.
Saved games are stored in the browser and are available on the same device and browser.

## Deploy

Deploy this repository as a Render Blueprint using `render.yaml`. Render builds and serves the ASP.NET Core website over HTTPS.

## Repository layout

- `Server\` — ASP.NET Core app, API contracts, endpoints, and in-memory game service.
- `wwwroot\` — browser app, styles, and static assets.
- `render.yaml` — Render Blueprint configuration.
- `Paradox.http` — sample API requests.
