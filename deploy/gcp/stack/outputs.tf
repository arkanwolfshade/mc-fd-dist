# The group names its server, and reserves the address, so neither is known here. To find
# them: gcloud compute instance-groups managed list-instances mc-fd-dist --zone us-west1-b
output "group" {
  value = google_compute_instance_group_manager.server.name
}

output "zone" {
  value = google_compute_instance_group_manager.server.zone
}
