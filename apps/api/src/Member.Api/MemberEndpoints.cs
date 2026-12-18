using System.Security.Claims;
using HealthWeb.Shared;

namespace Member.Api;

public static class MemberEndpoints
{
    private const string MemberServicesPhone = "1-800-555-0100";
    private const string ProviderServicesPhone = "1-800-555-0101";

    public static WebApplication MapMemberEndpoints(this WebApplication app)
    {
        app.MapGet("/api/v1/members/me", async (ClaimsPrincipal user, MemberRepository repository, CancellationToken cancellationToken) =>
        {
            var profile = await LoadProfileAsync(user, repository, cancellationToken);
            return Results.Ok(new MemberResponse(
                profile.MemberId,
                profile.MemberNumber,
                profile.FirstName,
                profile.LastName,
                profile.Email,
                DateOnly.FromDateTime(profile.Dob),
                profile.Zip,
                new PlanSummary(profile.PlanId, profile.PlanName, profile.PlanType)));
        });

        app.MapGet("/api/v1/members/me/id-card", async (ClaimsPrincipal user, MemberRepository repository, CancellationToken cancellationToken) =>
        {
            var profile = await LoadProfileAsync(user, repository, cancellationToken);
            return Results.Ok(new IdCardResponse(
                profile.MemberId,
                profile.MemberNumber,
                $"{profile.FirstName} {profile.LastName}",
                profile.GroupNumber,
                profile.PlanName,
                profile.PlanType,
                DateOnly.FromDateTime(profile.EffectiveDate),
                profile.RxBin,
                profile.RxPcn,
                profile.RxGroup,
                new Copays(profile.CopayPrimary, profile.CopaySpecialist, profile.CopayUrgent, profile.CopayEr),
                profile.PayerId,
                MemberServicesPhone,
                ProviderServicesPhone));
        });

        return app;
    }

    private static async Task<MemberProfileRow> LoadProfileAsync(
        ClaimsPrincipal user, MemberRepository repository, CancellationToken cancellationToken)
    {
        var memberId = CurrentMember.From(user).MemberId;
        return await repository.FindProfileAsync(memberId, cancellationToken)
            ?? throw new ApiException(ApiErrorCode.NotFound, "Member not found.");
    }
}
