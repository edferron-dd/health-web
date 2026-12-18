using System.Globalization;
using HealthWeb.Shared;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace Auth.Api;

public sealed class AccessTokenIssuer(JwtSettings settings)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromHours(8);

    private readonly SigningCredentials _credentials = new(settings.CreateSigningKey(), SecurityAlgorithms.HmacSha256);

    public string Issue(int memberId, string email, string name)
    {
        var now = DateTime.UtcNow;
        var descriptor = new SecurityTokenDescriptor
        {
            Issuer = settings.Issuer,
            Audience = settings.Audience,
            IssuedAt = now,
            Expires = now + Lifetime,
            SigningCredentials = _credentials,
            Claims = new Dictionary<string, object>
            {
                ["sub"] = memberId.ToString(CultureInfo.InvariantCulture),
                ["email"] = email,
                ["name"] = name,
            },
        };

        return new JsonWebTokenHandler().CreateToken(descriptor);
    }
}
