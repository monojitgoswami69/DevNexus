from django.urls import path
from . import views

urlpatterns = [
    path("users/", views.list_users, name="user_list"),
    path("users/create/", views.create_user, name="user_create"),
    path("users/<int:user_id>/delete/", views.delete_user, name="user_delete"),
    path("orders/", views.list_orders, name="order_list"),
]
