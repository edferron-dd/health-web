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
    PlanSummary Plan);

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
