using Microsoft.AspNetCore.Http.HttpResults;

namespace Paradox;

internal static class TableGameEndpoints
{
    public static WebApplication MapTableGameEndpoints(this WebApplication app)
    {
        app.MapPost("/api/table-games", IResult (
            CreateTableGameRequest body,
            ITableGameService games,
            CancellationToken cancellationToken) =>
        {
            _ = cancellationToken;
            var result = games.Create(body);
            return result.Response is null
                ? ToProblem(result)
                : TypedResults.Created($"/api/table-games/{result.Response.Pin}", result.Response);
        })
        .WithName("CreateTableGame")
        .WithSummary("Host an online Chess or Dreidel room")
        .WithDescription("Creates a PIN room and joins its host as the first player.")
        .Produces<TableGameJoinedResponse>(StatusCodes.Status201Created)
        .ProducesProblem(StatusCodes.Status400BadRequest);

        app.MapGet("/api/table-games/{pin}", IResult (
            string pin,
            HttpRequest request,
            ITableGameService games,
            CancellationToken cancellationToken) =>
        {
            _ = cancellationToken;
            var playerId = request.Headers["X-Player-Id"].FirstOrDefault();
            var snapshot = games.GetSnapshot(pin, playerId, out var unauthorized);
            if (unauthorized)
                return TypedResults.Problem("Your player session could not be verified.", statusCode: StatusCodes.Status401Unauthorized);
            return snapshot is null
                ? TypedResults.Problem("That game PIN was not found.", statusCode: StatusCodes.Status404NotFound)
                : TypedResults.Ok(snapshot);
        })
        .WithName("GetTableGame")
        .WithSummary("Read an online game's current state")
        .WithDescription("Returns the room and game state; a player identifier enables player-specific turn controls.")
        .Produces<TableGameSnapshotResponse>()
        .ProducesProblem(StatusCodes.Status401Unauthorized)
        .ProducesProblem(StatusCodes.Status404NotFound);

        app.MapPost("/api/table-games/{pin}/players", IResult (
            string pin,
            JoinTableGameRequest body,
            ITableGameService games,
            CancellationToken cancellationToken) =>
        {
            _ = cancellationToken;
            return ToJoinResult(games.Join(pin, body.Username));
        })
        .WithName("JoinTableGame")
        .WithSummary("Join a Chess or Dreidel room")
        .WithDescription("Adds a player to an open room and returns a private player identifier.")
        .Produces<TableGameJoinedResponse>()
        .ProducesProblem(StatusCodes.Status400BadRequest)
        .ProducesProblem(StatusCodes.Status404NotFound)
        .ProducesProblem(StatusCodes.Status409Conflict);

        app.MapPost("/api/table-games/{pin}/start", IResult (
            string pin,
            HttpRequest request,
            ITableGameService games,
            CancellationToken cancellationToken) =>
        {
            _ = cancellationToken;
            return ToHttpResult(games.Start(pin, request.Headers["X-Player-Id"].FirstOrDefault() ?? ""));
        })
        .WithName("StartTableGame")
        .WithSummary("Start a hosted table game")
        .WithDescription("The host starts once the room has enough players.")
        .Produces<TableGameSnapshotResponse>()
        .ProducesProblem(StatusCodes.Status401Unauthorized)
        .ProducesProblem(StatusCodes.Status404NotFound)
        .ProducesProblem(StatusCodes.Status409Conflict);

        app.MapPost("/api/table-games/{pin}/moves", IResult (
            string pin,
            ChessMoveRequest body,
            HttpRequest request,
            ITableGameService games,
            CancellationToken cancellationToken) =>
        {
            _ = cancellationToken;
            return ToHttpResult(games.Move(
                pin,
                request.Headers["X-Player-Id"].FirstOrDefault() ?? "",
                body));
        })
        .WithName("MakeChessMove")
        .WithSummary("Make a legal Chess move")
        .WithDescription("Accepts algebraic board squares and validates turn order, check, promotion, castling, and en passant.")
        .Produces<TableGameSnapshotResponse>()
        .ProducesProblem(StatusCodes.Status400BadRequest)
        .ProducesProblem(StatusCodes.Status401Unauthorized)
        .ProducesProblem(StatusCodes.Status404NotFound)
        .ProducesProblem(StatusCodes.Status409Conflict);

        app.MapPost("/api/table-games/{pin}/spin", IResult (
            string pin,
            HttpRequest request,
            ITableGameService games,
            CancellationToken cancellationToken) =>
        {
            _ = cancellationToken;
            return ToHttpResult(games.Spin(
                pin,
                request.Headers["X-Player-Id"].FirstOrDefault() ?? ""));
        })
        .WithName("SpinDreidel")
        .WithSummary("Spin the Dreidel")
        .WithDescription("Spins for the current player and applies the Nun, Gimel, Hey, or Shin token rule.")
        .Produces<TableGameSnapshotResponse>()
        .ProducesProblem(StatusCodes.Status401Unauthorized)
        .ProducesProblem(StatusCodes.Status404NotFound)
        .ProducesProblem(StatusCodes.Status409Conflict);

        app.MapPost("/api/table-games/{pin}/leave", IResult (
            string pin,
            LeaveGameRequest body,
            ITableGameService games,
            CancellationToken cancellationToken) =>
        {
            _ = cancellationToken;
            var result = games.Leave(pin, body.PlayerId);
            return result.Status == TableGameActionStatus.Success
                ? TypedResults.NoContent()
                : ToHttpResult(result);
        })
        .WithName("LeaveTableGame")
        .WithSummary("Leave a table game")
        .WithDescription("Removes a player and resolves a Chess resignation or remaining Dreidel winner.")
        .Produces(StatusCodes.Status204NoContent)
        .ProducesProblem(StatusCodes.Status401Unauthorized)
        .ProducesProblem(StatusCodes.Status404NotFound);

        return app;
    }

    private static IResult ToHttpResult(TableGameActionResult result) =>
        result.Status switch
        {
            TableGameActionStatus.Success => TypedResults.Ok(result.Snapshot),
            TableGameActionStatus.NotFound => TypedResults.Problem(result.Error, statusCode: StatusCodes.Status404NotFound),
            TableGameActionStatus.Unauthorized => TypedResults.Problem(result.Error, statusCode: StatusCodes.Status401Unauthorized),
            TableGameActionStatus.Conflict => TypedResults.Problem(result.Error, statusCode: StatusCodes.Status409Conflict),
            _ => TypedResults.Problem(result.Error, statusCode: StatusCodes.Status400BadRequest)
        };

    private static ProblemHttpResult ToProblem(TableGameCreateResult result) =>
        TypedResults.Problem(result.Error, statusCode: StatusCodes.Status400BadRequest);

    private static IResult ToJoinResult(TableGameJoinResult result) =>
        result.Status == TableGameActionStatus.Success
            ? TypedResults.Ok(result.Response)
            : result.Status switch
            {
                TableGameActionStatus.NotFound => TypedResults.Problem(result.Error, statusCode: StatusCodes.Status404NotFound),
                TableGameActionStatus.Conflict => TypedResults.Problem(result.Error, statusCode: StatusCodes.Status409Conflict),
                _ => TypedResults.Problem(result.Error, statusCode: StatusCodes.Status400BadRequest)
            };
}
