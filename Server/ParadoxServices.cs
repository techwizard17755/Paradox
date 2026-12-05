namespace Paradox;

/// <summary>Registers and maps Paradox's game service.</summary>
public static class ParadoxServices
{
    /// <summary>Registers the in-memory hosted-game service.</summary>
    public static IServiceCollection AddParadoxServices(this IServiceCollection services)
    {
        services.AddProblemDetails();
        services.AddExceptionHandler(options => { });
        services.AddValidation();
        services.AddSingleton<IGameService, GameService>();
        services.AddSingleton<ITableGameService, TableGameService>();
        return services;
    }

    /// <summary>Maps the live game API.</summary>
    public static WebApplication MapParadoxGameEndpoints(this WebApplication app) =>
        app.MapParadoxEndpoints();
}
