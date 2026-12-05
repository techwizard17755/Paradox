using System.Security.Cryptography;

namespace Paradox;

internal enum TableGameActionStatus
{
    Success,
    NotFound,
    Unauthorized,
    Conflict,
    BadRequest
}

internal sealed record TableGameActionResult(
    TableGameActionStatus Status,
    TableGameSnapshotResponse? Snapshot,
    string? Error);

internal sealed record TableGameCreateResult(
    TableGameActionStatus Status,
    TableGameJoinedResponse? Response,
    string? Error);

internal sealed record TableGameJoinResult(
    TableGameActionStatus Status,
    TableGameJoinedResponse? Response,
    string? Error);

internal interface ITableGameService
{
    TableGameCreateResult Create(CreateTableGameRequest request);
    TableGameJoinResult Join(string pin, string username);
    TableGameSnapshotResponse? GetSnapshot(string pin, string? playerId, out bool unauthorized);
    TableGameActionResult Start(string pin, string playerId);
    TableGameActionResult Move(string pin, string playerId, ChessMoveRequest move);
    TableGameActionResult Spin(string pin, string playerId);
    TableGameActionResult Leave(string pin, string playerId);
}

internal sealed class TableGameService : ITableGameService
{
    private const int InitialDreidelTokens = 10;
    private const int MaximumChessPlayers = 2;
    private const int MaximumDreidelPlayers = 12;
    private readonly object _gate = new();
    private readonly Dictionary<string, TableGame> _games = new(StringComparer.Ordinal);

    public TableGameCreateResult Create(CreateTableGameRequest request)
    {
        var username = request.Username?.Trim() ?? "";
        if (username.Length is < 1 or > 20)
            return Invalid("Your name must be between 1 and 20 characters.");
        if (!Enum.IsDefined(request.GameType))
            return Invalid("Choose Chess or Dreidel.");

        lock (_gate)
        {
            string pin;
            do
            {
                pin = RandomNumberGenerator.GetInt32(100000, 1000000).ToString();
            } while (_games.ContainsKey(pin));

            var playerId = CreatePlayerId();
            var game = new TableGame(pin, request.GameType);
            var host = new Participant(playerId, username, isHost: true)
            {
                Color = request.GameType == TableGameType.Chess ? "White" : null
            };
            game.Players.Add(playerId, host);
            game.PlayerOrder.Add(playerId);
            if (request.GameType == TableGameType.Chess)
                game.PositionCounts[ChessPositionKey(game)] = 1;
            _games.Add(pin, game);
            return new(TableGameActionStatus.Success,
                new TableGameJoinedResponse(pin, playerId, username, request.GameType), null);
        }
    }

    public TableGameJoinResult Join(string pin, string username)
    {
        var name = username?.Trim() ?? "";
        if (name.Length is < 1 or > 20)
            return InvalidJoin("Your name must be between 1 and 20 characters.");

        lock (_gate)
        {
            if (!_games.TryGetValue(NormalizePin(pin), out var game))
                return new(TableGameActionStatus.NotFound, null, "That game PIN was not found.");
            if (game.Status != TableGameStatus.Lobby)
                return new(TableGameActionStatus.Conflict, null, "This game has already started.");
            var playerLimit = game.GameType == TableGameType.Chess ? MaximumChessPlayers : MaximumDreidelPlayers;
            if (game.Players.Count >= playerLimit)
                return new(TableGameActionStatus.Conflict, null, "This game is full.");
            if (game.Players.Values.Any(player =>
                    string.Equals(player.Username, name, StringComparison.OrdinalIgnoreCase)))
                return new(TableGameActionStatus.Conflict, null, "That name is already in this game. Try another one.");

            var playerId = CreatePlayerId();
            var participant = new Participant(playerId, name, isHost: false)
            {
                Color = game.GameType == TableGameType.Chess ? "Black" : null
            };
            game.Players.Add(playerId, participant);
            game.PlayerOrder.Add(playerId);
            return new(TableGameActionStatus.Success,
                new TableGameJoinedResponse(game.Pin, playerId, name, game.GameType), null);
        }
    }

    public TableGameSnapshotResponse? GetSnapshot(string pin, string? playerId, out bool unauthorized)
    {
        lock (_gate)
        {
            unauthorized = false;
            if (!_games.TryGetValue(NormalizePin(pin), out var game))
                return null;
            if (playerId is not null && !game.Players.ContainsKey(playerId))
            {
                unauthorized = true;
                return null;
            }
            return Snapshot(game, playerId);
        }
    }

    public TableGameActionResult Start(string pin, string playerId)
    {
        lock (_gate)
        {
            if (!TryGetGameAndPlayer(pin, playerId, out var game, out var player, out var error))
                return error!;
            if (!player.IsHost)
                return Unauthorized("Only the host can start this game.");
            if (game.Status != TableGameStatus.Lobby)
                return Conflict("This game has already started.");
            var minimumPlayers = game.GameType == TableGameType.Chess ? 2 : 2;
            if (game.Players.Count < minimumPlayers)
                return Conflict("Wait for at least one other player to join.");

            game.Status = TableGameStatus.Playing;
            if (game.GameType == TableGameType.Dreidel)
            {
                foreach (var participant in game.Players.Values)
                {
                    participant.Tokens--;
                    game.Pot++;
                }
                game.CurrentDreidelPlayerId = game.PlayerOrder[0];
                game.LastSpin = null;
            }
            return Success(game, playerId);
        }
    }

    public TableGameActionResult Move(string pin, string playerId, ChessMoveRequest move)
    {
        lock (_gate)
        {
            if (!TryGetGameAndPlayer(pin, playerId, out var game, out var player, out var error))
                return error!;
            if (game.GameType != TableGameType.Chess)
                return Conflict("Moves are only used in Chess.");
            if (game.Status != TableGameStatus.Playing)
                return Conflict("This Chess game is not in progress.");

            var movingWhite = game.WhiteToMove;
            if (!string.Equals(player.Color, movingWhite ? "White" : "Black", StringComparison.Ordinal))
                return Conflict("It is not your turn.");

            if (!TryMoveChess(game, move, out var moveError))
                return new(TableGameActionStatus.BadRequest, Snapshot(game, playerId), moveError);
            return Success(game, playerId);
        }
    }

    public TableGameActionResult Spin(string pin, string playerId)
    {
        lock (_gate)
        {
            if (!TryGetGameAndPlayer(pin, playerId, out var game, out var player, out var error))
                return error!;
            if (game.GameType != TableGameType.Dreidel)
                return Conflict("Spinning is only used in Dreidel.");
            if (game.Status != TableGameStatus.Playing)
                return Conflict("This Dreidel game is not in progress.");
            if (game.CurrentDreidelPlayerId != playerId)
                return Conflict("Wait for your turn to spin.");

            if (game.Pot == 0)
            {
                foreach (var participant in game.Players.Values.Where(candidate => candidate.Tokens > 0))
                {
                    participant.Tokens--;
                    game.Pot++;
                }
            }

            var spin = RandomNumberGenerator.GetInt32(4) switch
            {
                0 => "Nun",
                1 => "Gimel",
                2 => "Hey",
                _ => "Shin"
            };
            game.LastSpin = spin;
            game.LastSpinBy = player.Username;
            switch (spin)
            {
                case "Gimel":
                    player.Tokens += game.Pot;
                    game.Pot = 0;
                    break;
                case "Hey":
                    var half = (game.Pot + 1) / 2;
                    player.Tokens += half;
                    game.Pot -= half;
                    break;
                case "Shin":
                    if (player.Tokens > 0)
                    {
                        player.Tokens--;
                        game.Pot++;
                    }
                    break;
            }

            var playersWithTokens = game.Players.Values.Where(candidate => candidate.Tokens > 0).ToArray();
            if (playersWithTokens.Length == 1)
            {
                game.Winner = playersWithTokens[0].Username;
                playersWithTokens[0].Tokens += game.Pot;
                game.Pot = 0;
                game.Result = $"{game.Winner} wins the Dreidel game!";
                game.Status = TableGameStatus.Finished;
            }
            else if (playersWithTokens.Length == 0)
            {
                game.Result = "The game is a draw: no tokens remain outside the pot.";
                game.Status = TableGameStatus.Finished;
            }
            else
            {
                game.CurrentDreidelPlayerId = NextDreidelPlayer(game, playerId);
            }
            return Success(game, playerId);
        }
    }

    public TableGameActionResult Leave(string pin, string playerId)
    {
        lock (_gate)
        {
            if (!_games.TryGetValue(NormalizePin(pin), out var game))
                return NotFound();
            if (!game.Players.TryGetValue(playerId, out var player))
                return Unauthorized("Your player session could not be found.");

            game.Players.Remove(playerId);
            game.PlayerOrder.Remove(playerId);
            if (game.Players.Count == 0)
            {
                _games.Remove(game.Pin);
                return new(TableGameActionStatus.Success, null, null);
            }

            if (player.IsHost)
                game.Players[game.PlayerOrder[0]].IsHost = true;

            if (game.GameType == TableGameType.Chess && game.Status == TableGameStatus.Playing)
            {
                var winner = game.Players.Values.Single();
                game.Winner = winner.Color;
                game.Result = $"{winner.Username} wins: the other player left the game.";
                game.Status = TableGameStatus.Finished;
            }
            else if (game.GameType == TableGameType.Dreidel &&
                     game.Status == TableGameStatus.Playing)
            {
                if (game.CurrentDreidelPlayerId == playerId)
                    game.CurrentDreidelPlayerId = NextDreidelPlayer(game, playerId);
                var withTokens = game.Players.Values.Where(candidate => candidate.Tokens > 0).ToArray();
                if (withTokens.Length == 1)
                {
                    game.Winner = withTokens[0].Username;
                    withTokens[0].Tokens += game.Pot;
                    game.Pot = 0;
                    game.Result = $"{game.Winner} wins the Dreidel game!";
                    game.Status = TableGameStatus.Finished;
                }
            }
            return new(TableGameActionStatus.Success, null, null);
        }
    }

    private static bool TryMoveChess(TableGame game, ChessMoveRequest move, out string error)
    {
        error = "That is not a legal Chess move.";
        if (!TryParseSquare(move.From, out var fromRow, out var fromColumn) ||
            !TryParseSquare(move.To, out var toRow, out var toColumn))
            return false;
        var piece = game.Board[fromRow][fromColumn];
        if (piece == '.' || char.IsUpper(piece) != game.WhiteToMove)
            return false;
        if (move.Promotion is not null &&
            !new[] { "q", "r", "b", "n" }.Contains(move.Promotion.ToLowerInvariant(), StringComparer.Ordinal))
            return false;
        if (move.Promotion is not null && char.ToLowerInvariant(piece) != 'p')
            return false;

        var legalMoves = LegalMoves(game, fromRow, fromColumn);
        if (!legalMoves.Contains((toRow, toColumn)))
            return false;

        var isPawn = char.ToLowerInvariant(piece) == 'p';
        var captured = game.Board[toRow][toColumn];
        if (isPawn && fromColumn != toColumn && captured == '.')
            captured = game.Board[fromRow][toColumn];
        ApplyChessMove(game, fromRow, fromColumn, toRow, toColumn, move.Promotion);
        game.HalfmoveClock = isPawn || captured != '.' ? 0 : game.HalfmoveClock + 1;
        game.WhiteToMove = !game.WhiteToMove;
        game.LastMove = $"{move.From.ToLowerInvariant()}–{move.To.ToLowerInvariant()}" +
            (move.Promotion is null ? "" : $"={move.Promotion.ToUpperInvariant()}");

        var position = ChessPositionKey(game);
        game.PositionCounts[position] = game.PositionCounts.GetValueOrDefault(position) + 1;
        var inCheck = IsKingInCheck(game.Board, game.WhiteToMove);
        game.IsCheck = inCheck;
        var hasLegalMove = AnyLegalMove(game);
        if (!hasLegalMove)
        {
            if (inCheck)
            {
                game.Winner = game.WhiteToMove ? "Black" : "White";
                game.Result = $"Checkmate — {game.Winner} wins!";
            }
            else
            {
                game.Result = "Draw by stalemate.";
            }
            game.Status = TableGameStatus.Finished;
        }
        else if (game.HalfmoveClock >= 100)
        {
            game.Result = "Draw by the fifty-move rule.";
            game.Status = TableGameStatus.Finished;
        }
        else if (game.PositionCounts[position] >= 3)
        {
            game.Result = "Draw by threefold repetition.";
            game.Status = TableGameStatus.Finished;
        }
        else if (IsInsufficientMaterial(game.Board))
        {
            game.Result = "Draw by insufficient material.";
            game.Status = TableGameStatus.Finished;
        }
        else
        {
            game.IsCheck = inCheck;
        }
        return true;
    }

    private static List<(int Row, int Column)> LegalMoves(TableGame game, int fromRow, int fromColumn)
    {
        var piece = game.Board[fromRow][fromColumn];
        var white = char.IsUpper(piece);
        var pseudoMoves = PseudoMoves(game.Board, fromRow, fromColumn, game.EnPassant, game.CastlingRights);
        var legal = new List<(int Row, int Column)>(pseudoMoves.Count);
        foreach (var (row, column) in pseudoMoves)
        {
            var copy = CloneBoard(game.Board);
            ApplyMoveToBoard(copy, fromRow, fromColumn, row, column, null, game.EnPassant);
            if (!IsKingInCheck(copy, white))
                legal.Add((row, column));
        }
        return legal;
    }

    private static List<(int Row, int Column)> PseudoMoves(
        char[][] board, int row, int column, string? enPassant, string castlingRights)
    {
        var moves = new List<(int Row, int Column)>();
        var piece = board[row][column];
        var white = char.IsUpper(piece);
        var kind = char.ToLowerInvariant(piece);
        var direction = white ? -1 : 1;

        void AddIfAvailable(int targetRow, int targetColumn)
        {
            if (!Inside(targetRow, targetColumn))
                return;
            var target = board[targetRow][targetColumn];
            if (target == '.' || char.ToLowerInvariant(target) != 'k' && char.IsUpper(target) != white)
                moves.Add((targetRow, targetColumn));
        }

        if (kind == 'p')
        {
            var nextRow = row + direction;
            if (Inside(nextRow, column) && board[nextRow][column] == '.')
            {
                moves.Add((nextRow, column));
                var startRow = white ? 6 : 1;
                if (row == startRow && board[nextRow + direction][column] == '.')
                    moves.Add((nextRow + direction, column));
            }
            foreach (var dc in new[] { -1, 1 })
            {
                var targetColumn = column + dc;
                if (!Inside(nextRow, targetColumn))
                    continue;
                var target = board[nextRow][targetColumn];
                if (target != '.' && char.ToLowerInvariant(target) != 'k' && char.IsUpper(target) != white)
                    moves.Add((nextRow, targetColumn));
                else if (string.Equals(Square(nextRow, targetColumn), enPassant, StringComparison.Ordinal))
                    moves.Add((nextRow, targetColumn));
            }
            return moves;
        }

        if (kind == 'n')
        {
            foreach (var (dr, dc) in new[] { (-2, -1), (-2, 1), (-1, -2), (-1, 2), (1, -2), (1, 2), (2, -1), (2, 1) })
                AddIfAvailable(row + dr, column + dc);
            return moves;
        }

        if (kind is 'b' or 'r' or 'q')
        {
            var directions = kind switch
            {
                'b' => new[] { (-1, -1), (-1, 1), (1, -1), (1, 1) },
                'r' => new[] { (-1, 0), (1, 0), (0, -1), (0, 1) },
                _ => new[] { (-1, -1), (-1, 1), (1, -1), (1, 1), (-1, 0), (1, 0), (0, -1), (0, 1) }
            };
            foreach (var (dr, dc) in directions)
            {
                var targetRow = row + dr;
                var targetColumn = column + dc;
                while (Inside(targetRow, targetColumn))
                {
                    var target = board[targetRow][targetColumn];
                    if (target == '.')
                        moves.Add((targetRow, targetColumn));
                    else
                    {
                        if (char.ToLowerInvariant(target) != 'k' && char.IsUpper(target) != white)
                            moves.Add((targetRow, targetColumn));
                        break;
                    }
                    targetRow += dr;
                    targetColumn += dc;
                }
            }
            return moves;
        }

        for (var dr = -1; dr <= 1; dr++)
        for (var dc = -1; dc <= 1; dc++)
        {
            if (dr != 0 || dc != 0)
                AddIfAvailable(row + dr, column + dc);
        }

        var homeRow = white ? 7 : 0;
        var kingSide = white ? "K" : "k";
        var queenSide = white ? "Q" : "q";
        if (row == homeRow && column == 4 && !IsSquareAttacked(board, homeRow, 4, !white))
        {
            if (castlingRights.Contains(kingSide, StringComparison.Ordinal) &&
                board[homeRow][5] == '.' && board[homeRow][6] == '.' &&
                board[homeRow][7] == (white ? 'R' : 'r') &&
                !IsSquareAttacked(board, homeRow, 5, !white) &&
                !IsSquareAttacked(board, homeRow, 6, !white))
                moves.Add((homeRow, 6));
            if (castlingRights.Contains(queenSide, StringComparison.Ordinal) &&
                board[homeRow][1] == '.' && board[homeRow][2] == '.' && board[homeRow][3] == '.' &&
                board[homeRow][0] == (white ? 'R' : 'r') &&
                !IsSquareAttacked(board, homeRow, 3, !white) &&
                !IsSquareAttacked(board, homeRow, 2, !white))
                moves.Add((homeRow, 2));
        }
        return moves;
    }

    private static void ApplyChessMove(
        TableGame game, int fromRow, int fromColumn, int toRow, int toColumn, string? promotion)
    {
        var board = game.Board;
        var piece = board[fromRow][fromColumn];
        var white = char.IsUpper(piece);
        var kind = char.ToLowerInvariant(piece);
        var target = board[toRow][toColumn];
        if (kind == 'p' && fromColumn != toColumn && target == '.' &&
            game.EnPassant == Square(toRow, toColumn))
            board[fromRow][toColumn] = '.';
        if (kind == 'k' && Math.Abs(toColumn - fromColumn) == 2)
        {
            var rookFrom = toColumn == 6 ? 7 : 0;
            var rookTo = toColumn == 6 ? 5 : 3;
            board[fromRow][rookTo] = board[fromRow][rookFrom];
            board[fromRow][rookFrom] = '.';
        }
        UpdateCastlingRights(game, piece, fromRow, fromColumn, target, toRow, toColumn);
        board[toRow][toColumn] = kind == 'p' && toRow is 0 or 7
            ? white
                ? char.ToUpperInvariant(promotion?.FirstOrDefault() ?? 'q')
                : char.ToLowerInvariant(promotion?.FirstOrDefault() ?? 'q')
            : piece;
        board[fromRow][fromColumn] = '.';
        game.EnPassant = kind == 'p' && Math.Abs(toRow - fromRow) == 2
            ? Square((fromRow + toRow) / 2, fromColumn)
            : null;
    }

    private static void ApplyMoveToBoard(
        char[][] board, int fromRow, int fromColumn, int toRow, int toColumn,
        string? promotion, string? enPassant)
    {
        var piece = board[fromRow][fromColumn];
        if (char.ToLowerInvariant(piece) == 'p' &&
            fromColumn != toColumn && board[toRow][toColumn] == '.' &&
            Square(toRow, toColumn) == enPassant)
            board[fromRow][toColumn] = '.';
        if (char.ToLowerInvariant(piece) == 'k' && Math.Abs(toColumn - fromColumn) == 2)
        {
            var rookFrom = toColumn == 6 ? 7 : 0;
            var rookTo = toColumn == 6 ? 5 : 3;
            board[fromRow][rookTo] = board[fromRow][rookFrom];
            board[fromRow][rookFrom] = '.';
        }
        board[toRow][toColumn] = char.ToLowerInvariant(piece) == 'p' && toRow is 0 or 7
            ? char.IsUpper(piece)
                ? char.ToUpperInvariant(promotion?.FirstOrDefault() ?? 'q')
                : char.ToLowerInvariant(promotion?.FirstOrDefault() ?? 'q')
            : piece;
        board[fromRow][fromColumn] = '.';
    }

    private static void UpdateCastlingRights(
        TableGame game, char piece, int fromRow, int fromColumn,
        char captured, int toRow, int toColumn)
    {
        if (piece == 'K') game.CastlingRights = game.CastlingRights.Replace("K", "", StringComparison.Ordinal).Replace("Q", "", StringComparison.Ordinal);
        if (piece == 'k') game.CastlingRights = game.CastlingRights.Replace("k", "", StringComparison.Ordinal).Replace("q", "", StringComparison.Ordinal);
        if (fromRow == 7 && fromColumn == 0 || toRow == 7 && toColumn == 0 && captured == 'R')
            game.CastlingRights = game.CastlingRights.Replace("Q", "", StringComparison.Ordinal);
        if (fromRow == 7 && fromColumn == 7 || toRow == 7 && toColumn == 7 && captured == 'R')
            game.CastlingRights = game.CastlingRights.Replace("K", "", StringComparison.Ordinal);
        if (fromRow == 0 && fromColumn == 0 || toRow == 0 && toColumn == 0 && captured == 'r')
            game.CastlingRights = game.CastlingRights.Replace("q", "", StringComparison.Ordinal);
        if (fromRow == 0 && fromColumn == 7 || toRow == 0 && toColumn == 7 && captured == 'r')
            game.CastlingRights = game.CastlingRights.Replace("k", "", StringComparison.Ordinal);
    }

    private static bool AnyLegalMove(TableGame game)
    {
        for (var row = 0; row < 8; row++)
        for (var column = 0; column < 8; column++)
        {
            var piece = game.Board[row][column];
            if (piece == '.' || char.IsUpper(piece) != game.WhiteToMove)
                continue;
            if (LegalMoves(game, row, column).Count > 0)
                return true;
        }
        return false;
    }

    private static bool IsKingInCheck(char[][] board, bool white)
    {
        var king = white ? 'K' : 'k';
        for (var row = 0; row < 8; row++)
        for (var column = 0; column < 8; column++)
            if (board[row][column] == king)
                return IsSquareAttacked(board, row, column, !white);
        return true;
    }

    private static bool IsSquareAttacked(char[][] board, int row, int column, bool byWhite)
    {
        var pawnSourceRow = row + (byWhite ? 1 : -1);
        foreach (var pawnColumn in new[] { column - 1, column + 1 })
            if (Inside(pawnSourceRow, pawnColumn) &&
                board[pawnSourceRow][pawnColumn] == (byWhite ? 'P' : 'p'))
                return true;

        foreach (var (dr, dc) in new[] { (-2, -1), (-2, 1), (-1, -2), (-1, 2), (1, -2), (1, 2), (2, -1), (2, 1) })
            if (Inside(row + dr, column + dc) &&
                board[row + dr][column + dc] == (byWhite ? 'N' : 'n'))
                return true;

        for (var dr = -1; dr <= 1; dr++)
        for (var dc = -1; dc <= 1; dc++)
            if ((dr != 0 || dc != 0) && Inside(row + dr, column + dc) &&
                board[row + dr][column + dc] == (byWhite ? 'K' : 'k'))
                return true;

        foreach (var (dr, dc) in new[] { (-1, -1), (-1, 1), (1, -1), (1, 1), (-1, 0), (1, 0), (0, -1), (0, 1) })
        {
            var targetRow = row + dr;
            var targetColumn = column + dc;
            var distance = 1;
            while (Inside(targetRow, targetColumn))
            {
                var piece = board[targetRow][targetColumn];
                if (piece != '.')
                {
                    if (char.IsUpper(piece) == byWhite)
                    {
                        var kind = char.ToLowerInvariant(piece);
                        var diagonal = dr != 0 && dc != 0;
                        if (kind == 'q' || diagonal && kind == 'b' || !diagonal && kind == 'r' ||
                            distance == 1 && kind == 'k')
                            return true;
                    }
                    break;
                }
                targetRow += dr;
                targetColumn += dc;
                distance++;
            }
        }
        return false;
    }

    private static bool IsInsufficientMaterial(char[][] board)
    {
        var nonKings = new List<(char Piece, int Row, int Column)>();
        for (var row = 0; row < 8; row++)
        for (var column = 0; column < 8; column++)
        {
            var piece = board[row][column];
            if (piece != '.' && char.ToLowerInvariant(piece) != 'k')
                nonKings.Add((piece, row, column));
        }
        if (nonKings.Count == 0)
            return true;
        if (nonKings.Count == 1 && char.ToLowerInvariant(nonKings[0].Piece) is 'b' or 'n')
            return true;
        return nonKings.All(entry => char.ToLowerInvariant(entry.Piece) == 'b') &&
            nonKings.Select(entry => (entry.Row + entry.Column) % 2).Distinct().Count() == 1;
    }

    private static string ChessPositionKey(TableGame game) =>
        string.Concat(game.Board.Select(row => new string(row))) + (game.WhiteToMove ? "w" : "b") +
        game.CastlingRights + (game.EnPassant ?? "-");

    private static char[][] CloneBoard(char[][] board) => board.Select(row => (char[])row.Clone()).ToArray();
    private static bool Inside(int row, int column) => row is >= 0 and < 8 && column is >= 0 and < 8;
    private static string Square(int row, int column) => $"{(char)('a' + column)}{8 - row}";

    private static bool TryParseSquare(string square, out int row, out int column)
    {
        row = 0;
        column = 0;
        if (square is null || square.Length != 2)
            return false;
        var normalized = square.ToLowerInvariant();
        if (normalized[0] is < 'a' or > 'h' || normalized[1] is < '1' or > '8')
            return false;
        column = normalized[0] - 'a';
        row = 8 - (normalized[1] - '0');
        return true;
    }

    private static string? NextDreidelPlayer(TableGame game, string afterPlayerId)
    {
        var startIndex = game.PlayerOrder.IndexOf(afterPlayerId);
        for (var offset = 1; offset <= game.PlayerOrder.Count; offset++)
        {
            var index = (startIndex + offset) % game.PlayerOrder.Count;
            var playerId = game.PlayerOrder[index];
            if (game.Players.TryGetValue(playerId, out var participant) && participant.Tokens > 0)
                return playerId;
        }
        return game.PlayerOrder.FirstOrDefault();
    }

    private static TableGameSnapshotResponse Snapshot(TableGame game, string? playerId)
    {
        game.Players.TryGetValue(playerId ?? "", out var player);
        var current = game.CurrentDreidelPlayerId is not null &&
            game.Players.TryGetValue(game.CurrentDreidelPlayerId, out var currentPlayer)
                ? currentPlayer.Username
                : null;
        return new TableGameSnapshotResponse(
            game.Pin,
            game.GameType,
            game.Status,
            game.PlayerOrder.Where(game.Players.ContainsKey).Select(id =>
            {
                var participant = game.Players[id];
                return new TableGamePlayerResponse(
                    participant.Username,
                    participant.Color,
                    participant.Tokens,
                    participant.IsHost);
            }).ToArray(),
            game.GameType == TableGameType.Chess
                ? game.Board.Select(row => new string(row)).ToArray()
                : Array.Empty<string>(),
            player?.Color,
            game.GameType == TableGameType.Chess
                ? game.WhiteToMove ? "White" : "Black"
                : null,
            current,
            player is not null && (game.GameType == TableGameType.Chess
                ? string.Equals(player.Color, game.WhiteToMove ? "White" : "Black", StringComparison.Ordinal)
                : game.CurrentDreidelPlayerId == playerId),
            player?.IsHost ?? false,
            game.GameType == TableGameType.Chess && game.IsCheck,
            game.Winner,
            game.Result,
            game.Pot,
            game.LastSpin,
            game.LastSpinBy,
            game.LastMove);
    }

    private bool TryGetGameAndPlayer(
        string pin, string playerId, out TableGame game, out Participant player,
        out TableGameActionResult? error)
    {
        if (!_games.TryGetValue(NormalizePin(pin), out game!))
        {
            player = null!;
            error = NotFound();
            return false;
        }
        if (!game.Players.TryGetValue(playerId, out player!))
        {
            error = Unauthorized("Your player session could not be found.");
            return false;
        }
        error = null;
        return true;
    }

    private static TableGameActionResult Success(TableGame game, string? playerId) =>
        new(TableGameActionStatus.Success, Snapshot(game, playerId), null);

    private static TableGameCreateResult Invalid(string error) =>
        new(TableGameActionStatus.BadRequest, null, error);

    private static TableGameJoinResult InvalidJoin(string error) =>
        new(TableGameActionStatus.BadRequest, null, error);

    private static TableGameActionResult NotFound() =>
        new(TableGameActionStatus.NotFound, null, "That game PIN was not found.");

    private static TableGameActionResult Conflict(string error) =>
        new(TableGameActionStatus.Conflict, null, error);

    private static TableGameActionResult Unauthorized(string error) =>
        new(TableGameActionStatus.Unauthorized, null, error);

    private static string NormalizePin(string pin) => pin.Trim();
    private static string CreatePlayerId() => Convert.ToHexString(RandomNumberGenerator.GetBytes(16));

    private sealed class TableGame(string pin, TableGameType gameType)
    {
        public string Pin { get; } = pin;
        public TableGameType GameType { get; } = gameType;
        public Dictionary<string, Participant> Players { get; } = new(StringComparer.Ordinal);
        public List<string> PlayerOrder { get; } = [];
        public TableGameStatus Status { get; set; }
        public char[][] Board { get; } = [
            "rnbqkbnr".ToCharArray(),
            "pppppppp".ToCharArray(),
            "........".ToCharArray(),
            "........".ToCharArray(),
            "........".ToCharArray(),
            "........".ToCharArray(),
            "PPPPPPPP".ToCharArray(),
            "RNBQKBNR".ToCharArray()
        ];
        public bool WhiteToMove { get; set; } = true;
        public string CastlingRights { get; set; } = "KQkq";
        public string? EnPassant { get; set; }
        public int HalfmoveClock { get; set; }
        public Dictionary<string, int> PositionCounts { get; } = new(StringComparer.Ordinal);
        public bool IsCheck { get; set; }
        public string? Winner { get; set; }
        public string? Result { get; set; }
        public string? LastMove { get; set; }
        public int Pot { get; set; }
        public string? LastSpin { get; set; }
        public string? LastSpinBy { get; set; }
        public string? CurrentDreidelPlayerId { get; set; }
    }

    private sealed class Participant(string id, string username, bool isHost)
    {
        public string Id { get; } = id;
        public string Username { get; } = username;
        public bool IsHost { get; set; } = isHost;
        public string? Color { get; set; }
        public int Tokens { get; set; } = InitialDreidelTokens;
    }
}
