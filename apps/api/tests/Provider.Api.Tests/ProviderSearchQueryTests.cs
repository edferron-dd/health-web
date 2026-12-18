using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Primitives;
using Provider.Api.Providers;
using HealthWeb.Shared;
using Xunit;

namespace Provider.Api.Tests;

public sealed class ProviderSearchQueryTests
{
    [Fact]
    public void Applies_defaults_when_only_type_is_given()
    {
        var query = ProviderSearchQuery.Parse(Query(("type", "dentist")));

        Assert.Equal(new ProviderSearchQuery("dentist", null, 25, null, null, null, 1, 20), query);
    }

    [Fact]
    public void Normalizes_type_case_and_trims_text_filters()
    {
        var query = ProviderSearchQuery.Parse(Query(("type", "Dentist"), ("name", "  Nair  "), ("specialty", " General Dentistry ")));

        Assert.Equal("dentist", query.Type);
        Assert.Equal("Nair", query.Name);
        Assert.Equal("General Dentistry", query.Specialty);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("optometrist")]
    public void Rejects_missing_or_unknown_type(string? type)
    {
        var query = type is null ? Query() : Query(("type", type));

        AssertValidationFailed(() => ProviderSearchQuery.Parse(query));
    }

    [Theory]
    [InlineData("5537")]
    [InlineData("553745")]
    [InlineData("55A74")]
    public void Rejects_malformed_zip(string zip)
    {
        AssertValidationFailed(() => ProviderSearchQuery.Parse(Query(("type", "dentist"), ("zip", zip))));
    }

    [Fact]
    public void Clamps_radius_and_page_size_to_their_maximums()
    {
        var query = ProviderSearchQuery.Parse(Query(("type", "dentist"), ("radius", "500"), ("pageSize", "999")));

        Assert.Equal(100, query.Radius);
        Assert.Equal(50, query.PageSize);
    }

    [Theory]
    [InlineData("radius", "0")]
    [InlineData("radius", "-5")]
    [InlineData("radius", "ten")]
    [InlineData("pageSize", "0")]
    [InlineData("page", "0")]
    [InlineData("page", "1.5")]
    public void Rejects_non_positive_or_non_numeric_paging_and_radius(string key, string value)
    {
        AssertValidationFailed(() => ProviderSearchQuery.Parse(Query(("type", "dentist"), (key, value))));
    }

    [Theory]
    [InlineData("true", true)]
    [InlineData("False", false)]
    public void Parses_accepting_new_case_insensitively(string raw, bool expected)
    {
        var query = ProviderSearchQuery.Parse(Query(("type", "dentist"), ("acceptingNew", raw)));

        Assert.Equal(expected, query.AcceptingNew);
    }

    [Fact]
    public void Rejects_accepting_new_that_is_not_boolean()
    {
        AssertValidationFailed(() => ProviderSearchQuery.Parse(Query(("type", "dentist"), ("acceptingNew", "yes"))));
    }

    [Fact]
    public void Treats_empty_optional_values_as_absent()
    {
        var query = ProviderSearchQuery.Parse(Query(("type", "dentist"), ("zip", ""), ("name", "   "), ("radius", "")));

        Assert.Null(query.Zip);
        Assert.Null(query.Name);
        Assert.Equal(25, query.Radius);
    }

    private static QueryCollection Query(params (string Key, string Value)[] pairs) =>
        new(pairs.GroupBy(p => p.Key).ToDictionary(g => g.Key, g => new StringValues(g.Select(p => p.Value).ToArray())));

    private static void AssertValidationFailed(Action action)
    {
        var exception = Assert.Throws<ApiException>(action);
        Assert.Equal(ApiErrorCode.ValidationFailed, exception.Code);
    }
}
