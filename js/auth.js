/* CHAO · Sesión — login y carga inicial de datos (antes en app.js) */
function setAuthUI(authenticated) {
  document.querySelector('#login-screen').classList.toggle('open', !authenticated);
  document.querySelector('#login-screen').setAttribute('aria-hidden', String(authenticated));
  document.querySelector('#app-shell').classList.toggle('locked', !authenticated);
}

async function initAuth() {
  if (!supabaseClient) { setAuthUI(true); restoreSavedView(); return; }
  const { data } = await supabaseClient.auth.getSession();
  isAuthenticated = Boolean(data.session);
  setAuthUI(isAuthenticated);
  if (isAuthenticated && !initialLoadDone) {
    initialLoadDone = true;
    await loadAuthenticatedData();
  }
  supabaseClient.auth.onAuthStateChange(async (event, session) => {
    isAuthenticated = Boolean(session);
    setAuthUI(isAuthenticated);
    if (event === 'SIGNED_IN' && isAuthenticated && !initialLoadDone) {
      initialLoadDone = true;
      await loadAuthenticatedData();
    } else if (event === 'SIGNED_OUT') {
      stopOrdersRealtime();
      initialLoadDone = false;
    }
  });
}

async function loadAuthenticatedData() {
  await loadProducts();
  await Promise.all([loadOrders(), loadClients()]);
  startOrdersRealtime();
  restoreSavedView();
}


document.querySelector('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const errorElement = document.querySelector('#login-error');
  errorElement.textContent = '';
  if (!supabaseClient) { errorElement.textContent = 'El acceso no está disponible. Contacta al administrador.'; return; }
  try {
    const { error } = await supabaseClient.auth.signInWithPassword({ email: form.elements.email.value, password: form.elements.password.value });
    if (error) {
      console.error(error);
      errorElement.textContent = 'No se pudo iniciar sesión. Revisa el correo y la contraseña e inténtalo de nuevo.';
    }
  } catch (error) {
    console.error(error);
    errorElement.textContent = 'No se pudo conectar al servicio de acceso. Revisa tu conexión e inténtalo de nuevo.';
  }
});

updateCurrentDate();
renderHomeOrders();
renderClients();
renderProducts();
updateMetric();
refreshIcons();
restoreSavedView();
initAuth();

