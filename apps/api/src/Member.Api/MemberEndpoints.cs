using System.Security.Claims;
using System.Text.RegularExpressions;
using HealthWeb.Shared;

namespace Member.Api;

public static class MemberEndpoints
{
    private const string MemberServicesPhone = "1-800-555-0100";
    private const string ProviderServicesPhone = "1-800-555-0101";
    private const int MaxNameLength = 60;
    private const int MaxEmailLength = 200;

    private static readonly Regex EmailPattern = new(@"^[^@\s]+@[^@\s]+\.[^@\s]+$", RegexOptions.CultureInvariant);
    private static readonly Regex ZipPattern = new(@"^\d{5}$", RegexOptions.CultureInvariant);
    // Digits plus the usual separators; 7 to 15 digits once separators are removed.
    private static readonly Regex PhonePattern = new(@"^\+?[0-9 ().-]{7,20}$", RegexOptions.CultureInvariant);

    public static WebApplication MapMemberEndpoints(this WebApplication app)
    {
        app.MapGet("/api/v1/members/me", async (ClaimsPrincipal user, MemberRepository repository, CancellationToken cancellationToken) =>
        {
            var profile = await LoadProfileAsync(user, repository, cancellationToken);
            return Results.Ok(ToMemberResponse(profile));
        });

        app.MapPut("/api/v1/members/me", async (
            UpdateProfileRequest? request,
            ClaimsPrincipal user,
            MemberRepository repository,
            IMetrics metrics,
            CancellationToken cancellationToken) =>
        {
            var update = ValidateProfile(request);
            var memberId = CurrentMember.From(user).MemberId;
            if (!await repository.UpdateProfileAsync(memberId, update, cancellationToken))
            {
                throw new ApiException(ApiErrorCode.Conflict, "That email is already used by another account.");
            }

            metrics.Increment("healthweb.member.profile_updated");
            var profile = await LoadProfileAsync(user, repository, cancellationToken);
            return Results.Ok(ToMemberResponse(profile));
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

    private static MemberResponse ToMemberResponse(MemberProfileRow profile) => new(
        profile.MemberId,
        profile.MemberNumber,
        profile.FirstName,
        profile.LastName,
        profile.Email,
        DateOnly.FromDateTime(profile.Dob),
        profile.Zip,
        profile.Phone,
        new PlanSummary(profile.PlanId, profile.PlanName, profile.PlanType));

    public static MemberRepository.ProfileUpdate ValidateProfile(UpdateProfileRequest? request)
    {
        if (request is null) throw Invalid("Request body is required.");

        var firstName = RequiredName(request.FirstName, "First name");
        var lastName = RequiredName(request.LastName, "Last name");

        var email = request.Email?.Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(email)) throw Invalid("Email is required.");
        if (email.Length > MaxEmailLength || !EmailPattern.IsMatch(email)) throw Invalid("Email is not valid.");

        var zip = request.Zip?.Trim() ?? "";
        if (!ZipPattern.IsMatch(zip)) throw Invalid("ZIP code must be 5 digits.");

        var phone = request.Phone?.Trim();
        if (string.IsNullOrEmpty(phone))
        {
            phone = null;
        }
        else
        {
            var digits = phone.Count(char.IsAsciiDigit);
            if (!PhonePattern.IsMatch(phone) || digits < 7 || digits > 15)
            {
                throw Invalid("Phone must be 7 to 15 digits, such as 763-555-0142.");
            }
        }

        return new MemberRepository.ProfileUpdate(firstName, lastName, email, zip, phone);
    }

    private static string RequiredName(string? value, string label)
    {
        var name = value?.Trim();
        if (string.IsNullOrEmpty(name)) throw Invalid($"{label} is required.");
        if (name.Length > MaxNameLength) throw Invalid($"{label} must be {MaxNameLength} characters or fewer.");
        return name;
    }

    private static ApiException Invalid(string message) => new(ApiErrorCode.ValidationFailed, message);

    private static async Task<MemberProfileRow> LoadProfileAsync(
        ClaimsPrincipal user, MemberRepository repository, CancellationToken cancellationToken)
    {
        var memberId = CurrentMember.From(user).MemberId;
        return await repository.FindProfileAsync(memberId, cancellationToken)
            ?? throw new ApiException(ApiErrorCode.NotFound, "Member not found.");
    }
}
