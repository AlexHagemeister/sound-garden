-- Sound Garden as a Mac app: open it and the garden opens in the browser; quit it and the server stops.
on garden(what)
	return do shell script "/bin/bash " & quoted form of POSIX path of (path to resource "garden.sh") & " " & what
end garden

on openGarden()
	try
		open location garden("start")
		return true
	on error why
		activate
		display alert "The garden couldn't open" message why as critical
		return false
	end try
end openGarden

on run
	if not openGarden() then quit
end run

-- its icon clicked again while it is open: the page again, and the server too if it had stopped
on reopen
	openGarden()
end reopen

on quit
	try
		garden("stop")
	end try
	continue quit
end quit
