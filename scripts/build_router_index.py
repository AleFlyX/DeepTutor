"""Generate the lazy API routing index from the current checkout."""

import argparse
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from deeptutor.api.router_index import INDEX_PATH, source_fingerprint  # noqa: E402
from deeptutor.services.file_io import atomic_write_text  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=INDEX_PATH)
    output = parser.parse_args().output

    # Build from the eagerly mounted routers, even in a native profile checkout.
    os.environ["DEEPTUTOR_CHAT_ENGINE"] = "python"

    from starlette.routing import WebSocketRoute

    from deeptutor.api.main import _router_loader

    routers = {}
    for reference, router in _router_loader.records.items():
        # Router-level lifecycle callbacks must be installed eagerly by FastAPI.
        if (
            router.on_startup
            or router.on_shutdown
            or type(router.lifespan_context).__name__ != "_DefaultLifespan"
        ):
            continue
        patterns = []
        for route in router.routes:
            if not hasattr(route, "path") or not hasattr(route, "name"):
                raise ValueError(f"Unsupported nested route: {reference}")
            patterns.append(
                {
                    "path": route.path,
                    "name": route.name,
                    "kind": "websocket" if isinstance(route, WebSocketRoute) else "http",
                    "methods": sorted(getattr(route, "methods", None) or []),
                }
            )
        routers[reference] = patterns

    index = {"fingerprint": source_fingerprint(), "routers": routers}
    atomic_write_text(output, json.dumps(index, indent=2) + "\n")
    print(f"Indexed {len(routers)} routers; {sum(map(len, routers.values()))} routes")


if __name__ == "__main__":
    main()
