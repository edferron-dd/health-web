namespace Member.Api;

public sealed record PlanSummary(int PlanId, string Name, string Type);

public sealed record MemberResponse(
    int MemberId,
    string MemberNumber,
    string FirstName,
    string LastName,
    string Email,
    DateOnly Dob,
    string Zip,
    string? Phone,
    PlanSummary Plan);

public sealed record UpdateProfileRequest(string? FirstName, string? LastName, string? Email, string? Zip, string? Phone);

public sealed record Copays(int PrimaryCare, int Specialist, int UrgentCare, int EmergencyRoom);

public sealed record IdCardResponse(
    int MemberId,
    string MemberNumber,
    string MemberName,
    string GroupNumber,
    string PlanName,
    string PlanType,
    DateOnly EffectiveDate,
    string RxBin,
    string RxPcn,
    string RxGroup,
    Copays Copays,
    string PayerId,
    string MemberServicesPhone,
    string ProviderServicesPhone);

public sealed record WellnessProgramResponse(
    int ProgramId,
    string Name,
    string Category,
    string Description,
    int DurationWeeks,
    string? Reward,
    bool Enrolled);

public sealed record EnrollmentResponse(
    int EnrollmentId,
    int ProgramId,
    string ProgramName,
    DateTime EnrolledAt,
    string Status);

public sealed record AppointmentProvider(
    int ProviderId,
    string Type,
    string Name,
    string PracticeName,
    string Specialty,
    string Address,
    string City,
    string State,
    string Zip,
    string Phone);

public sealed record AppointmentResponse(
    int AppointmentId,
    DateTime StartsAt,
    int DurationMinutes,
    string? Reason,
    DateTime CreatedAt,
    DateTime UpdatedAt,
    AppointmentProvider Provider);
