from fastapi import APIRouter

router = APIRouter()


@router.get("/metrics")
def metrics():
    return {"ok": True}


class MetricsFormatter:
    def format(self, value: int) -> str:
        return f"metric={value}"
