"""test_search.py: does search put the right chunk in the top 5? Compares all three methods.

A result only counts if it's the right car, the right generation AND contains the fact.
"""

import json

from retrieve import search

TOP = 5
tests = json.load(open("tests_search.json"))


def place_of_answer(test, method):
    for place, hit in enumerate(search(test["q"], TOP, method), start=1):
        if (hit["car"] == test["car"] and test.get("generation", "") in hit["generation"]
                and all(n.lower() in hit["text"].lower() for n in test["needs"])):
            return place
    return None


print(f"{'keyword':>8} {'meaning':>8} {'hybrid':>8}   question")
found = {"keyword": 0, "meaning": 0, "hybrid": 0}
for test in tests:
    places = {m: place_of_answer(test, m) for m in found}
    for m, p in places.items():
        found[m] += p is not None
    print(" ".join(f"{('#' + str(p)) if p else 'miss':>8}" for p in places.values()), " ", test["q"])
print("\nFound in top", TOP, {m: f"{n}/{len(tests)}" for m, n in found.items()})
