export default function LogoutButton() {
  return (
    <form action="/api/auth/logout" method="post">
      <button className="nav-logout" type="submit">
        Log out
      </button>
    </form>
  );
}
