"""Luma parser tests — feed both JSON-LD and __NEXT_DATA__ fixtures."""

from __future__ import annotations

from jobbird.models import SourceName
from jobbird.sources.luma import _parse


def test_parses_jsonld_event_into_event_bucket():
    html = """
    <html><head>
    <script type="application/ld+json">
    {
      "@type": "Event",
      "name": "Python Melbourne Meetup",
      "startDate": "2026-06-20T18:00:00+10:00",
      "url": "https://lu.ma/pymel",
      "location": {"name": "Carlton"},
      "organizer": {"name": "PyClub"}
    }
    </script></head><body></body></html>
    """
    events, hacks = _parse(html)
    assert len(events) == 1
    assert hacks == []
    ev = events[0]
    assert ev.title == "Python Melbourne Meetup"
    assert ev.organizer == "PyClub"
    assert ev.location == "Carlton"
    assert ev.source == SourceName.luma


def test_classifies_hackathon_into_hackathon_bucket():
    html = """
    <html><head>
    <script type="application/ld+json">
    {
      "@type": "Event",
      "name": "Global Online Hackathon",
      "startDate": "2026-06-20T18:00:00+00:00",
      "url": "https://lu.ma/hack",
      "location": {"name": "Online"},
      "organizer": {"name": "AnyHost"}
    }
    </script></head><body></body></html>
    """
    events, hacks = _parse(html)
    assert events == []
    assert len(hacks) == 1
    assert hacks[0].source == SourceName.luma


def test_parses_next_data_event_when_no_jsonld():
    # Luma's hydrated payload shape — name + start_at + url is enough.
    html = """
    <html><head>
    <script id="__NEXT_DATA__" type="application/json">
    {"props":{"pageProps":{"items":[
        {"name":"AI Hackathon Berlin","start_at":"2026-07-05T09:00:00Z",
         "url":"https://lu.ma/ai-hack","geo_address_info":{"city_state":"Berlin"},
         "host":{"name":"AI Club"}}
    ]}}}
    </script></head><body></body></html>
    """
    events, hacks = _parse(html)
    assert events == []
    assert len(hacks) == 1
    assert hacks[0].title == "AI Hackathon Berlin"
    assert hacks[0].location == "Berlin"


def test_dedups_when_same_url_in_jsonld_and_next_data():
    html = """
    <html><head>
    <script type="application/ld+json">
    {"@type":"Event","name":"Dup Event",
     "startDate":"2026-06-01T10:00:00Z","url":"https://lu.ma/dup",
     "location":{"name":"X"},"organizer":{"name":"Y"}}
    </script>
    <script id="__NEXT_DATA__" type="application/json">
    {"items":[{"name":"Dup Event","start_at":"2026-06-01T10:00:00Z",
      "url":"https://lu.ma/dup"}]}
    </script></head><body></body></html>
    """
    events, hacks = _parse(html)
    assert len(events) + len(hacks) == 1


def test_skips_rows_without_required_fields():
    html = """
    <html><head>
    <script type="application/ld+json">
    {"@type":"Event","name":"","startDate":"2026-06-20T18:00:00Z","url":""}
    </script></head><body></body></html>
    """
    events, hacks = _parse(html)
    assert events == [] and hacks == []
