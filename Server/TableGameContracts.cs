using System.ComponentModel.DataAnnotations;

namespace Paradox;

/// <summary>Payload for creating a Chess or Dreidel room.</summary>
public sealed record CreateTableGameRequest
{
    /// <summary>The game to host.</summary>
    [Required]
    public required TableGameType GameType { get; init; }

    /// <summary>Name the host uses while playing.</summary>
    [Required, StringLength(20, MinimumLength = 1)]
    public required string Username { get; init; }
}

/// <summary>Payload for joining a Chess or Dreidel room.</summary>
public sealed record JoinTableGameRequest
{
    /// <summary>Name shown to other players.</summary>
    [Required, StringLength(20, MinimumLength = 1)]
    public required string Username { get; init; }
}

/// <summary>A move in algebraic board coordinates, such as e2 to e4.</summary>
public sealed record ChessMoveRequest
{
    /// <summary>Starting square in algebraic notation.</summary>
    [Required, RegularExpression("^[a-h][1-8]$")]
    public required string From { get; init; }

    /// <summary>Destination square in algebraic notation.</summary>
    [Required, RegularExpression("^[a-h][1-8]$")]
    public required string To { get; init; }

    /// <summary>Optional promotion piece: q, r, b, or n.</summary>
    [RegularExpression("^[qrbnQRBN]$")]
    public string? Promotion { get; init; }
}

/// <summary>Credentials and join details returned when a player enters a room.</summary>
public sealed record TableGameJoinedResponse(
    string Pin,
    string PlayerId,
    string Username,
    TableGameType GameType);

/// <summary>One participant in a hosted table game.</summary>
public sealed record TableGamePlayerResponse(
    string Username,
    string? Color,
    int Tokens,
    bool IsHost);

/// <summary>Current public game state and the caller's permitted actions.</summary>
public sealed record TableGameSnapshotResponse(
    string Pin,
    TableGameType GameType,
    TableGameStatus Status,
    IReadOnlyList<TableGamePlayerResponse> Players,
    IReadOnlyList<string> Board,
    string? MyColor,
    string? TurnColor,
    string? CurrentTurnPlayer,
    bool IsMyTurn,
    bool IsHost,
    bool IsCheck,
    string? Winner,
    string? Result,
    int Pot,
    string? LastSpin,
    string? LastSpinBy,
    string? LastMove);

/// <summary>Supported online tabletop games.</summary>
public enum TableGameType
{
    /// <summary>Two-player chess.</summary>
    Chess,
    /// <summary>Multiplayer dreidel.</summary>
    Dreidel
}

/// <summary>Lifecycle state for an online tabletop game.</summary>
public enum TableGameStatus
{
    /// <summary>Players are joining the room.</summary>
    Lobby,
    /// <summary>The game is in progress.</summary>
    Playing,
    /// <summary>The game has ended.</summary>
    Finished
}
