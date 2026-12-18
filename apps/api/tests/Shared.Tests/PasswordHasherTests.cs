using HealthWeb.Shared;
using Xunit;

namespace Shared.Tests;

public sealed class PasswordHasherTests
{
    // Seeded credential for demo.member@example.com (db/seed/seed.sql).
    private const string SeededPassword = "Demo1234!";
    private const string SeededHash =
        "pbkdf2$sha256$100000$3JDPB96QfMxkY2zt2zjlUg==$uHIT0wIravaz4sdmtu1vjjGdG0RL8BpGyIvJCScf7cE=";

    [Fact]
    public void Verify_AcceptsSeededHashForDemoMember()
    {
        Assert.True(PasswordHasher.Verify(SeededPassword, SeededHash));
    }

    [Fact]
    public void Verify_RejectsWrongPasswordAgainstSeededHash()
    {
        Assert.False(PasswordHasher.Verify("Demo1234", SeededHash));
        Assert.False(PasswordHasher.Verify("demo1234!", SeededHash));
    }

    [Fact]
    public void Hash_ProducesContractFormat()
    {
        var hash = PasswordHasher.Hash("correct horse");
        var parts = hash.Split('$');

        Assert.Equal(5, parts.Length);
        Assert.Equal("pbkdf2", parts[0]);
        Assert.Equal("sha256", parts[1]);
        Assert.Equal("100000", parts[2]);
        Assert.Equal(16, Convert.FromBase64String(parts[3]).Length);
        Assert.Equal(32, Convert.FromBase64String(parts[4]).Length);
    }

    [Fact]
    public void Hash_RoundTripsThroughVerify()
    {
        var hash = PasswordHasher.Hash("correct horse");

        Assert.True(PasswordHasher.Verify("correct horse", hash));
        Assert.False(PasswordHasher.Verify("battery staple", hash));
    }

    [Fact]
    public void Hash_UsesFreshSaltEachTime()
    {
        Assert.NotEqual(PasswordHasher.Hash("same"), PasswordHasher.Hash("same"));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("plain-text-password")]
    [InlineData("pbkdf2$sha1$100000$AAAA$AAAA")]
    [InlineData("pbkdf2$sha256$abc$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")]
    [InlineData("pbkdf2$sha256$100000$not-base64!$uHIT0wIravaz4sdmtu1vjjGdG0RL8BpGyIvJCScf7cE=")]
    [InlineData("pbkdf2$sha256$100000$3JDPB96QfMxkY2zt2zjlUg==$c2hvcnQ=")]
    public void Verify_ReturnsFalseForMalformedStoredHash(string? stored)
    {
        Assert.False(PasswordHasher.Verify(SeededPassword, stored));
    }
}
