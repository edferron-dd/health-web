using System.Globalization;
using System.Security.Claims;

namespace HealthWeb.Shared;

public readonly record struct CurrentMember(int MemberId)
{
    public static CurrentMember From(ClaimsPrincipal user)
    {
        var subject = user.FindFirst("sub")?.Value;
        if (!int.TryParse(subject, NumberStyles.None, CultureInfo.InvariantCulture, out var memberId) || memberId <= 0)
        {
            throw new ApiException(ApiErrorCode.Unauthorized, "Access token does not identify a member.");
        }

        return new CurrentMember(memberId);
    }
}
