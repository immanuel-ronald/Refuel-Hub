self.addEventListener('push',event=>{
  const alert=event.data.json();
  event.waitUntil(self.registration.showNotification('RefuelHub',{body:alert.message,tag:alert.id}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/athlete?tab=orders'));
});
