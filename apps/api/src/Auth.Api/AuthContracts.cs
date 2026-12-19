namespace Auth.Api;

public sealed record RegisterRequest(
    string? Email,
    string? Password,
    string? FirstName,
    string? LastName,
    string? Dob,
    string? Zip,
    int? PlanId);

public sealed record RegisterResponse(int MemberId, string MemberNumber, string Email);

public sealed record LoginRequest(string? Email, string? Password);

public sealed record LoginResponse(string AccessToken, string TokenType, int ExpiresIn, LoginMember Member);

public sealed record LoginMember(int MemberId, string FirstName, string LastName);

public sealed record ChangePasswordRequest(string? CurrentPassword, string? NewPassword);
