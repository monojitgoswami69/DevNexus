from django.db import models


class User(models.Model):
    """A registered user account."""

    email = models.CharField(max_length=255)
    password = models.CharField(max_length=128)
    created_at = models.DateTimeField(auto_now_add=True)


class Order(models.Model):
    """A customer order record."""

    user = models.ForeignKey(User, on_delete=models.CASCADE)
    total = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(max_length=50, default="pending")
