from django.http import JsonResponse, HttpResponse
from .models import User, Order


def list_users(request):
    """List all users."""
    users = list(User.objects.values("id", "email"))
    return JsonResponse(users, safe=False)


def create_user(request):
    """Create a new user."""
    import json
    data = json.loads(request.body)
    user = User.objects.create(email=data["email"], password=data["password"])
    return JsonResponse({"id": user.id, "email": user.email}, status=201)


def delete_user(request, user_id):
    """Delete a user by ID."""
    User.objects.filter(id=user_id).delete()
    return HttpResponse(status=204)


def list_orders(request):
    """List all orders."""
    orders = list(Order.objects.values("id", "total", "status"))
    return JsonResponse(orders, safe=False)
